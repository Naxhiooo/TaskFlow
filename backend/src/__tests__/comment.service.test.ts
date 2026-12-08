import { commentService } from '../services/comment.service';
import { commentRepository } from '../repositories/comment.repository';
import { taskRepository } from '../repositories/task.repository';
import { projectRepository } from '../repositories/project.repository';
import { userRepository } from '../repositories/user.repository';
import { activityRepository } from '../repositories/activity.repository';
import { notificationService } from '../services/notification.service';
import { realtime } from '../services/realtime.service';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/comment.repository');
jest.mock('../repositories/task.repository');
jest.mock('../repositories/project.repository');
jest.mock('../repositories/user.repository');
jest.mock('../repositories/activity.repository');
jest.mock('../services/notification.service');
jest.mock('../services/realtime.service');

const COMMENT_ID = '55555555-5555-4555-8555-555555555555';

// User IDs are UUIDs, as in the database: mentions of anything else are ignored.
const AUTHOR    = '00000000-0000-4000-8000-000000000001';
const CREATOR   = '00000000-0000-4000-8000-000000000002';
const ASSIGNEE  = '00000000-0000-4000-8000-000000000003';
const MENTIONED = '00000000-0000-4000-8000-000000000004';
const OUTSIDER  = '00000000-0000-4000-8000-000000000009';

const mockComment = {
  id: COMMENT_ID,
  content: 'Looks good!',
  taskId: 'task-1',
  authorId: 'user-1',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockTask = {
  id: 'task-1',
  title: 'Fix auth bug',
  creatorId: CREATOR,
  assignees: [{ userId: ASSIGNEE }],
};

const mockAuthor = { id: AUTHOR, name: 'Alex Demo', email: 'alex@test.com', avatarUrl: null, createdAt: new Date() };

/** Sets who is a member of the project, as projectRepository.filterMemberIds reports it. */
const withMembers = (...members: string[]) =>
  (projectRepository.filterMemberIds as jest.Mock).mockImplementation(
    async (_projectId: string, ids: string[]) => ids.filter((id) => members.includes(id)),
  );

const notifiedUsers = () => (notificationService.send as jest.Mock).mock.calls.map((c) => c[0].userId);
const mentionCalls  = () => (notificationService.send as jest.Mock).mock.calls.filter((c) => c[0].type === 'comment.mention');

// ── Tests ──────────────────────────────────────────────────────────────
describe('commentService.create', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (commentRepository.create as jest.Mock).mockResolvedValue(mockComment);
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockAuthor);
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);
    withMembers(AUTHOR, CREATOR, ASSIGNEE, MENTIONED);
  });

  it('sends the task again to the project\'s open boards, whose cards count its comments', async () => {
    await commentService.create('task-1', AUTHOR, 'Looks good!', 'proj-1');

    expect(realtime.tasksChanged).toHaveBeenCalledWith('proj-1', ['task-1']);
  });

  it('logs the comment in the task\'s history, with the start of its text', async () => {
    await commentService.create('task-1', AUTHOR, 'Looks good!', 'proj-1');

    expect(activityRepository.create).toHaveBeenCalledWith({
      action: 'comment.created', projectId: 'proj-1', userId: AUTHOR,
      entityId: 'task-1', entityType: 'task',
      metadata: { title: 'Fix auth bug', commentId: COMMENT_ID, excerpt: 'Looks good!' },
    });
  });

  it('keeps the comment when its entry and notices fail afterwards', async () => {
    (activityRepository.create as jest.Mock).mockRejectedValueOnce(new Error('Mongo down'));
    (userRepository.findById as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));

    await expect(commentService.create('task-1', AUTHOR, 'Hola', 'proj-1')).resolves.toBe(mockComment);
  });

  it('notifies task creator and assignees (excluding author)', async () => {
    await commentService.create('task-1', AUTHOR, 'Looks good!', 'proj-1');

    expect(notificationService.send).toHaveBeenCalledTimes(2);
    expect(notifiedUsers()).toContain(CREATOR);
    expect(notifiedUsers()).toContain(ASSIGNEE);
  });

  it('does NOT notify the author if they are also the creator', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue({ ...mockTask, creatorId: AUTHOR });

    await commentService.create('task-1', AUTHOR, 'My comment', 'proj-1');

    expect(notifiedUsers()).not.toContain(AUTHOR);
  });

  it('sends mention notifications to mentioned users not already notified', async () => {
    await commentService.create('task-1', AUTHOR, 'Hey @user4!', 'proj-1', [MENTIONED]);

    expect(mentionCalls()).toHaveLength(1);
    expect(mentionCalls()[0][0].userId).toBe(MENTIONED);
  });

  it('does NOT send duplicate mention notification if mentioned user is already a recipient', async () => {
    // The assignee already gets comment.created and is also mentioned.
    await commentService.create('task-1', AUTHOR, 'Hey @user3!', 'proj-1', [ASSIGNEE]);

    expect(mentionCalls()).toHaveLength(0);
  });

  it('only notifies current members, not a creator who has left the project', async () => {
    withMembers(AUTHOR, ASSIGNEE);

    await commentService.create('task-1', AUTHOR, 'Hola', 'proj-1');

    expect(notifiedUsers()).toEqual([ASSIGNEE]);
    expect(projectRepository.filterMemberIds).toHaveBeenCalledWith('proj-1', expect.arrayContaining([CREATOR, ASSIGNEE]));
  });

  it('ignores mentions of people who are not members of the project', async () => {
    await commentService.create('task-1', AUTHOR, 'Hola @alguien', 'proj-1', [OUTSIDER, 'no-es-un-uuid']);

    expect(mentionCalls()).toHaveLength(0);
    expect(notifiedUsers()).not.toContain(OUTSIDER);
  });

  it('sends one mention per person even if the same ID is repeated', async () => {
    await commentService.create('task-1', AUTHOR, 'Hola', 'proj-1', [MENTIONED, MENTIONED]);

    expect(mentionCalls()).toHaveLength(1);
  });

  it('rejects mentionIds that is not a list, before creating the comment', async () => {
    await expect(commentService.create('task-1', AUTHOR, 'Hola', 'proj-1', 'x' as never))
      .rejects.toThrow(new AppError('mentionIds must be a list of user IDs', 400));
    expect(commentRepository.create).not.toHaveBeenCalled();
  });

  it('looks the task up within the project in the URL', async () => {
    await commentService.create('task-1', AUTHOR, 'Looks good!', 'proj-1');

    expect(taskRepository.findById).toHaveBeenCalledWith('task-1', 'proj-1');
  });

  it('throws 404 and creates nothing when the task is not in the project', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(commentService.create('task-1', AUTHOR, 'Hola', 'proj-2'))
      .rejects.toThrow(new AppError('Task not found', 404));
    expect(commentRepository.create).not.toHaveBeenCalled();
    expect(notificationService.send).not.toHaveBeenCalled();
  });
});

describe('commentService.update', () => {
  it('throws 404 if comment not found', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(commentService.update(COMMENT_ID, 'user-1', 'new content', 'task-1', 'proj-1'))
      .rejects.toThrow(new AppError('Comment not found', 404));
  });

  it('only finds the comment on the task and project in the URL', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(commentService.update(COMMENT_ID, 'user-1', 'new content', 'task-2', 'proj-2'))
      .rejects.toThrow(new AppError('Comment not found', 404));
    expect(commentRepository.findById).toHaveBeenCalledWith(COMMENT_ID, 'task-2', 'proj-2');
    expect(commentRepository.update).not.toHaveBeenCalled();
  });

  it('throws 404 for a malformed comment ID without querying the database', async () => {
    await expect(commentService.update('\u0000', 'user-1', 'new content', 'task-1', 'proj-1'))
      .rejects.toThrow(new AppError('Comment not found', 404));
    expect(commentRepository.findById).not.toHaveBeenCalled();
  });

  it('throws 403 if user is not the author', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);

    await expect(commentService.update(COMMENT_ID, 'other-user', 'new content', 'task-1', 'proj-1'))
      .rejects.toThrow(new AppError('Forbidden', 403));
  });

  it('updates comment when author matches', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);
    (commentRepository.update as jest.Mock).mockResolvedValue({ ...mockComment, content: 'updated' });

    const result = await commentService.update(COMMENT_ID, 'user-1', 'updated', 'task-1', 'proj-1');
    expect(result.content).toBe('updated');
    expect(commentRepository.update).toHaveBeenCalledWith(COMMENT_ID, 'task-1', 'updated');
  });
});

describe('commentService.delete', () => {
  it('throws 404 and deletes nothing when the comment is not on the task in the URL', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(commentService.delete(COMMENT_ID, 'user-1', 'task-2', 'proj-1'))
      .rejects.toThrow(new AppError('Comment not found', 404));
    expect(commentRepository.delete).not.toHaveBeenCalled();
  });

  it('throws 403 if user is not the author', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);

    await expect(commentService.delete(COMMENT_ID, 'intruder', 'task-1', 'proj-1'))
      .rejects.toThrow(new AppError('Forbidden', 403));
  });

  it('lets an ADMIN or the OWNER delete someone else\'s comment, and not a MEMBER', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);
    const asRole = (role: string) => (projectRepository.findMember as jest.Mock).mockResolvedValue({ userId: 'moderator', role });

    asRole('MEMBER');
    await expect(commentService.delete(COMMENT_ID, 'moderator', 'task-1', 'proj-1')).rejects.toThrow(new AppError('Forbidden', 403));
    asRole('ADMIN');
    await commentService.delete(COMMENT_ID, 'moderator', 'task-1', 'proj-1');
    asRole('OWNER');
    await commentService.delete(COMMENT_ID, 'moderator', 'task-1', 'proj-1');

    expect(projectRepository.findMember).toHaveBeenCalledWith('proj-1', 'moderator');
    expect(commentRepository.delete).toHaveBeenCalledTimes(2);
  });

  it('still lets only the author edit a comment, whatever their role', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);
    (projectRepository.findMember as jest.Mock).mockResolvedValue({ userId: 'moderator', role: 'OWNER' });

    await expect(commentService.update(COMMENT_ID, 'moderator', 'Editado', 'task-1', 'proj-1')).rejects.toThrow(new AppError('Forbidden', 403));
  });

  it('deletes comment when author matches', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);
    (commentRepository.delete as jest.Mock).mockResolvedValue(undefined);

    await commentService.delete(COMMENT_ID, 'user-1', 'task-1', 'proj-1');
    expect(commentRepository.delete).toHaveBeenCalledWith(COMMENT_ID, 'task-1');
    expect(realtime.tasksChanged).toHaveBeenCalledWith('proj-1', ['task-1']);
  });
});
