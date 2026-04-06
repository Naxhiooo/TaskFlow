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

const mockComment = {
  id: 'comment-1',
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
});

describe('commentService.update', () => {
  it('throws 404 if comment not found', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(commentService.update('nonexistent', 'user-1', 'new content'))
      .rejects.toThrow(new AppError('Comment not found', 404));
  });

  it('throws 403 if user is not the author', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);

    await expect(commentService.update('comment-1', 'other-user', 'new content'))
      .rejects.toThrow(new AppError('Forbidden', 403));
  });

  it('updates comment when author matches', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);
    (commentRepository.update as jest.Mock).mockResolvedValue({ ...mockComment, content: 'updated' });

    const result = await commentService.update('comment-1', 'user-1', 'updated');
    expect(result.content).toBe('updated');
  });
});

describe('commentService.delete', () => {
  it('throws 403 if user is not the author', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);

    await expect(commentService.delete('comment-1', 'intruder'))
      .rejects.toThrow(new AppError('Forbidden', 403));
  });

  it('deletes comment when author matches', async () => {
    (commentRepository.findById as jest.Mock).mockResolvedValue(mockComment);
    (commentRepository.delete as jest.Mock).mockResolvedValue(undefined);

    await commentService.delete('comment-1', 'user-1');
    expect(commentRepository.delete).toHaveBeenCalledWith('comment-1');
  });
});
