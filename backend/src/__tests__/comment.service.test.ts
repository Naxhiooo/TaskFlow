import { commentService } from '../services/comment.service';
import { commentRepository } from '../repositories/comment.repository';
import { taskRepository } from '../repositories/task.repository';
import { userRepository } from '../repositories/user.repository';
import { notificationService } from '../services/notification.service';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/comment.repository');
jest.mock('../repositories/task.repository');
jest.mock('../repositories/user.repository');
jest.mock('../services/notification.service');

const COMMENT_ID = '55555555-5555-4555-8555-555555555555';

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
  creatorId: 'user-2',
  assignees: [{ userId: 'user-3' }],
};

const mockAuthor = { id: 'user-1', name: 'Alex Demo', email: 'alex@test.com', avatarUrl: null, createdAt: new Date() };

// ── Tests ──────────────────────────────────────────────────────────────
describe('commentService.create', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (commentRepository.create as jest.Mock).mockResolvedValue(mockComment);
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockAuthor);
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);
  });

  it('notifies task creator and assignees (excluding author)', async () => {
    await commentService.create('task-1', 'user-1', 'Looks good!', 'proj-1');

    expect(notificationService.send).toHaveBeenCalledTimes(2);
    const calls = (notificationService.send as jest.Mock).mock.calls.map((c) => c[0].userId);
    expect(calls).toContain('user-2'); // creator
    expect(calls).toContain('user-3'); // assignee
  });

  it('does NOT notify the author if they are also the creator', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue({ ...mockTask, creatorId: 'user-1' });

    await commentService.create('task-1', 'user-1', 'My comment', 'proj-1');

    const calls = (notificationService.send as jest.Mock).mock.calls.map((c) => c[0].userId);
    expect(calls).not.toContain('user-1');
  });

  it('sends mention notifications to mentioned users not already notified', async () => {
    await commentService.create('task-1', 'user-1', 'Hey @user4!', 'proj-1', ['user-4']);

    const calls = (notificationService.send as jest.Mock).mock.calls;
    const mentionCall = calls.find((c) => c[0].type === 'comment.mention');
    expect(mentionCall).toBeDefined();
    expect(mentionCall[0].userId).toBe('user-4');
  });

  it('does NOT send duplicate mention notification if mentioned user is already a recipient', async () => {
    // user-3 is already an assignee (gets comment.created), also mentioned
    await commentService.create('task-1', 'user-1', 'Hey @user3!', 'proj-1', ['user-3']);

    const mentionCalls = (notificationService.send as jest.Mock).mock.calls.filter((c) => c[0].type === 'comment.mention');
    expect(mentionCalls).toHaveLength(0);
  });

  it('looks the task up within the project in the URL', async () => {
    await commentService.create('task-1', 'user-1', 'Looks good!', 'proj-1');

    expect(taskRepository.findById).toHaveBeenCalledWith('task-1', 'proj-1');
  });

  it('throws 404 and creates nothing when the task is not in the project', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(commentService.create('task-1', 'user-1', 'Hola', 'proj-2'))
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

  it('deletes comment when author matches', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);
    (commentRepository.delete as jest.Mock).mockResolvedValue(undefined);

    await commentService.delete(COMMENT_ID, 'user-1', 'task-1', 'proj-1');
    expect(commentRepository.delete).toHaveBeenCalledWith(COMMENT_ID, 'task-1');
  });
});
