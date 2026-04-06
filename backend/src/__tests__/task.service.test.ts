import { taskService } from '../services/task.service';
import { taskRepository } from '../repositories/task.repository';
import { activityRepository } from '../repositories/activity.repository';
import { notificationService } from '../services/notification.service';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/task.repository');
jest.mock('../repositories/activity.repository');
jest.mock('../services/notification.service');
jest.mock('../repositories/user.repository');

const mockTask = {
  id: 'task-1',
  title: 'Fix login bug',
  description: null,
  status: 'TODO',
  priority: 'MEDIUM',
  dueDate: null,
  position: 0,
  projectId: 'proj-1',
  creatorId: 'user-1',
  createdAt: new Date(),
  updatedAt: new Date(),
  assignees: [],
  labels: [],
  _count: { comments: 0 },
};

const mockActor = { id: 'user-1', name: 'Alex Demo', email: 'alex@test.com', avatarUrl: null, createdAt: new Date() };

// ── Tests ──────────────────────────────────────────────────────────────
describe('taskService.getById', () => {
  it('throws 404 if task not found', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(taskService.getById('nonexistent')).rejects.toThrow(new AppError('Task not found', 404));
  });

  it('returns task when found', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);

    const result = await taskService.getById('task-1');
    expect(result.id).toBe('task-1');
  });
});

describe('taskService.create', () => {
  beforeEach(() => jest.clearAllMocks());

  it('creates task and logs activity', async () => {
    (taskRepository.create as jest.Mock).mockResolvedValue(mockTask);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);

    await taskService.create('proj-1', 'user-1', { title: 'Fix login bug', assigneeIds: [] });

    expect(taskRepository.create).toHaveBeenCalledWith('proj-1', 'user-1', expect.objectContaining({ title: 'Fix login bug' }));
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'task.created' }));
  });

  it('sends assignment notification to new assignees (excluding creator)', async () => {
    const taskWithAssignee = { ...mockTask, assignees: [{ userId: 'user-2' }] };
    (taskRepository.create as jest.Mock).mockResolvedValue(taskWithAssignee);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockActor);
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);

    await taskService.create('proj-1', 'user-1', { title: 'Fix login bug', assigneeIds: ['user-2'] });

    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-2',
      type: 'task.assigned',
    }));
  });

  it('does NOT notify the creator when they assign themselves', async () => {
    const taskSelfAssigned = { ...mockTask, assignees: [{ userId: 'user-1' }] };
    (taskRepository.create as jest.Mock).mockResolvedValue(taskSelfAssigned);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);

    await taskService.create('proj-1', 'user-1', { title: 'Self task', assigneeIds: ['user-1'] });

    expect(notificationService.send).not.toHaveBeenCalled();
  });
});

describe('taskService.update — change detection', () => {
  beforeEach(() => jest.clearAllMocks());

  const setup = (existing: Partial<typeof mockTask> = {}) => {
    (taskRepository.findById as jest.Mock).mockResolvedValue({ ...mockTask, ...existing });
    (taskRepository.update as jest.Mock).mockResolvedValue({ ...mockTask, ...existing });
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockActor);
  };

  it('logs activity with action task.status_changed when status changes', async () => {
    setup({ status: 'TODO' });

    await taskService.update('task-1', 'user-1', 'proj-1', { status: 'DONE' });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'task.status_changed',
      metadata: expect.objectContaining({
        changes: expect.objectContaining({ status: { from: 'TODO', to: 'DONE' } }),
      }),
    }));
  });

  it('logs action task.updated when only priority changes', async () => {
    setup({ priority: 'LOW' });

    await taskService.update('task-1', 'user-1', 'proj-1', { priority: 'HIGH' });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'task.updated',
      metadata: expect.objectContaining({
        changes: expect.objectContaining({ priority: { from: 'LOW', to: 'HIGH' } }),
      }),
    }));
  });

  it('does NOT log activity if nothing changed (e.g., position-only drag)', async () => {
    setup();

    await taskService.update('task-1', 'user-1', 'proj-1', { position: 2 });

    expect(activityRepository.create).not.toHaveBeenCalled();
  });

  it('captures multiple changes in a single update', async () => {
    setup({ status: 'TODO', priority: 'LOW' });

    await taskService.update('task-1', 'user-1', 'proj-1', { status: 'IN_PROGRESS', priority: 'HIGH' });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        changes: expect.objectContaining({
          status:   { from: 'TODO',  to: 'IN_PROGRESS' },
          priority: { from: 'LOW',   to: 'HIGH' },
        }),
      }),
    }));
  });

  it('notifies newly added assignees only', async () => {
    setup({ assignees: [{ userId: 'user-2' }] as never[] });
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);

    await taskService.update('task-1', 'user-1', 'proj-1', { assigneeIds: ['user-2', 'user-3'] });

    expect(notificationService.send).toHaveBeenCalledTimes(1);
    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-3' }));
  });
});

describe('taskService.delete', () => {
  it('deletes task and logs activity', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);
    (taskRepository.delete as jest.Mock).mockResolvedValue(undefined);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);

    await taskService.delete('task-1', 'user-1', 'proj-1');

    expect(taskRepository.delete).toHaveBeenCalledWith('task-1');
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'task.deleted' }));
  });
});
