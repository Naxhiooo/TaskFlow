import { taskService } from '../services/task.service';
import { taskRepository } from '../repositories/task.repository';
import { labelRepository } from '../repositories/label.repository';
import { projectRepository } from '../repositories/project.repository';
import { activityRepository } from '../repositories/activity.repository';
import { notificationService } from '../services/notification.service';
import { realtime } from '../services/realtime.service';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/task.repository');
jest.mock('../repositories/label.repository');
jest.mock('../repositories/project.repository');
jest.mock('../repositories/activity.repository');
jest.mock('../services/notification.service');
jest.mock('../services/realtime.service');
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

// Assignee IDs are UUIDs, as in the database: anything else is dropped.
const CREATOR  = '00000000-0000-4000-8000-000000000001';
const MEMBER_2 = '00000000-0000-4000-8000-000000000002';
const MEMBER_3 = '00000000-0000-4000-8000-000000000003';
const OUTSIDER = '00000000-0000-4000-8000-000000000009';

/** Sets who is a member of the project, as projectRepository.filterMemberIds reports it. */
const withMembers = (...members: string[]) =>
  (projectRepository.filterMemberIds as jest.Mock).mockImplementation(
    async (_projectId: string, ids: string[]) => ids.filter((id) => members.includes(id)),
  );

const notifiedUsers = () => (notificationService.send as jest.Mock).mock.calls.map((c) => c[0].userId);

// ── Tests ──────────────────────────────────────────────────────────────
describe('taskService.getById', () => {
  it('throws 404 if task not found', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(taskService.getById('nonexistent', 'proj-1')).rejects.toThrow(new AppError('Task not found', 404));
  });

  it('returns task when found', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);

    const result = await taskService.getById('task-1', 'proj-1');
    expect(result.id).toBe('task-1');
  });

  it('looks the task up within the given project', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);

    await taskService.getById('task-1', 'proj-1');
    expect(taskRepository.findById).toHaveBeenCalledWith('task-1', 'proj-1');
  });
});

describe('taskService.create', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    withMembers(CREATOR, MEMBER_2, MEMBER_3);
  });

  it('creates task and logs activity', async () => {
    (taskRepository.create as jest.Mock).mockResolvedValue(mockTask);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);

    await taskService.create('proj-1', 'user-1', { title: 'Fix login bug', assigneeIds: [] });

    expect(taskRepository.create).toHaveBeenCalledWith('proj-1', 'user-1', expect.objectContaining({ title: 'Fix login bug' }));
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'task.created' }));
  });

  it('sends the new task to the project\'s open boards', async () => {
    (taskRepository.create as jest.Mock).mockResolvedValue(mockTask);

    await taskService.create('proj-1', 'user-1', { title: 'Fix login bug' });

    expect(realtime.taskCreated).toHaveBeenCalledWith('proj-1', mockTask);
  });

  it('sends assignment notification to new assignees (excluding creator)', async () => {
    const taskWithAssignee = { ...mockTask, assignees: [{ userId: MEMBER_2, user: { name: 'Beto' } }] };
    (taskRepository.create as jest.Mock).mockResolvedValue(taskWithAssignee);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockActor);
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);

    await taskService.create('proj-1', CREATOR, { title: 'Fix login bug', assigneeIds: [MEMBER_2] });

    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({
      userId: MEMBER_2,
      type: 'task.assigned',
    }));
  });

  it('does NOT notify the creator when they assign themselves', async () => {
    const taskSelfAssigned = { ...mockTask, assignees: [{ userId: CREATOR, user: { name: 'Alex Demo' } }] };
    (taskRepository.create as jest.Mock).mockResolvedValue(taskSelfAssigned);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);

    await taskService.create('proj-1', CREATOR, { title: 'Self task', assigneeIds: [CREATOR] });

    expect(taskRepository.create).toHaveBeenCalledWith('proj-1', CREATOR, expect.objectContaining({ assigneeIds: [CREATOR] }));
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('logs who it was assigned to in the task\'s history', async () => {
    (taskRepository.create as jest.Mock).mockResolvedValue({ ...mockTask, assignees: [{ userId: MEMBER_2, user: { name: 'Beto' } }] });
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockActor);

    await taskService.create('proj-1', CREATOR, { title: 'Fix login bug', assigneeIds: [MEMBER_2] });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'task.assigned', entityId: 'task-1', entityType: 'task',
      metadata: { title: 'Fix login bug', added: ['Beto'], removed: [] },
    }));
  });

  it('creates the task even when its entries and notices fail afterwards', async () => {
    (taskRepository.create as jest.Mock).mockResolvedValue({ ...mockTask, assignees: [{ userId: MEMBER_2, user: { name: 'Beto' } }] });
    (activityRepository.create as jest.Mock).mockRejectedValueOnce(new Error('Mongo down'));
    (userRepository.findById as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));

    await expect(taskService.create('proj-1', CREATOR, { title: 'Fix login bug', assigneeIds: [MEMBER_2] }))
      .resolves.toEqual(expect.objectContaining({ id: 'task-1' }));
    expect(realtime.taskCreated).toHaveBeenCalled();
  });

  it('drops assignees who are not members of the project', async () => {
    (taskRepository.create as jest.Mock).mockResolvedValue(mockTask);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockActor);
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);

    await taskService.create('proj-1', CREATOR, { title: 'x', assigneeIds: [MEMBER_2, OUTSIDER, 'no-es-un-uuid'] });

    expect(taskRepository.create).toHaveBeenCalledWith('proj-1', CREATOR, expect.objectContaining({ assigneeIds: [MEMBER_2] }));
    expect(notifiedUsers()).toEqual([MEMBER_2]);
  });

  it('rejects assigneeIds that is not a list', async () => {
    await expect(taskService.create('proj-1', CREATOR, { title: 'x', assigneeIds: 'x' as never }))
      .rejects.toThrow(new AppError('assigneeIds must be a list of user IDs', 400));
    expect(taskRepository.create).not.toHaveBeenCalled();
  });
});

describe('taskService.create — labels', () => {
  const LABEL = '44444444-4444-4444-8444-444444444444';

  beforeEach(() => {
    jest.clearAllMocks();
    (taskRepository.create as jest.Mock).mockResolvedValue(mockTask);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
  });

  it('rejects labels that belong to another project', async () => {
    (labelRepository.countInProject as jest.Mock).mockResolvedValue(0);

    await expect(taskService.create('proj-1', 'user-1', { title: 'x', labelIds: [LABEL] }))
      .rejects.toThrow(new AppError('Alguna etiqueta ya no existe en este proyecto.', 400));
    expect(labelRepository.countInProject).toHaveBeenCalledWith([LABEL], 'proj-1');
    expect(taskRepository.create).not.toHaveBeenCalled();
  });

  it('rejects the task when only some of the labels are in the project', async () => {
    (labelRepository.countInProject as jest.Mock).mockResolvedValue(1);

    await expect(taskService.create('proj-1', 'user-1', { title: 'x', labelIds: [LABEL, '44444444-4444-4444-8444-000000000002'] }))
      .rejects.toThrow(new AppError('Alguna etiqueta ya no existe en este proyecto.', 400));
    expect(taskRepository.create).not.toHaveBeenCalled();
  });

  it('rejects malformed label IDs without querying the database', async () => {
    await expect(taskService.create('proj-1', 'user-1', { title: 'x', labelIds: ['\u0000'] }))
      .rejects.toThrow(AppError);
    expect(labelRepository.countInProject).not.toHaveBeenCalled();
    expect(taskRepository.create).not.toHaveBeenCalled();
  });

  it('creates the task when every label is in the project', async () => {
    (labelRepository.countInProject as jest.Mock).mockResolvedValue(1);

    await taskService.create('proj-1', 'user-1', { title: 'x', labelIds: [LABEL] });
    expect(taskRepository.create).toHaveBeenCalled();
  });
});

describe('taskService.update — change detection', () => {
  beforeEach(() => jest.clearAllMocks());

  const setup = (existing: Partial<typeof mockTask> = {}) => {
    (taskRepository.findById as jest.Mock).mockResolvedValue({ ...mockTask, ...existing });
    (taskRepository.update as jest.Mock).mockResolvedValue({ task: { ...mockTask, ...existing }, reordered: [] });
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockActor);
    withMembers(CREATOR, MEMBER_2, MEMBER_3);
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
    setup({ assignees: [{ userId: MEMBER_2, user: { name: 'Beto' } }] as never[] });
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);

    await taskService.update('task-1', 'user-1', 'proj-1', { assigneeIds: [MEMBER_2, MEMBER_3] });

    expect(notificationService.send).toHaveBeenCalledTimes(1);
    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({ userId: MEMBER_3 }));
  });

  it('logs who was assigned and who was taken off in an entry of its own', async () => {
    const beto  = { userId: MEMBER_2, user: { name: 'Beto' } };
    const carla = { userId: MEMBER_3, user: { name: 'Carla' } };
    setup({ assignees: [beto] as never[] });
    (taskRepository.update as jest.Mock).mockResolvedValue({ task: { ...mockTask, assignees: [carla] }, reordered: [] });

    await taskService.update('task-1', 'user-1', 'proj-1', { assigneeIds: [MEMBER_3] });

    expect(activityRepository.create).toHaveBeenCalledTimes(1);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'task.assigned', entityId: 'task-1', entityType: 'task',
      metadata: { title: 'Fix login bug', added: ['Carla'], removed: ['Beto'] },
    }));
  });

  it('logs the labels by name when they change', async () => {
    const BUG  = '00000000-0000-4000-8000-0000000000aa';
    const IDEA = '00000000-0000-4000-8000-0000000000bb';
    setup({ labels: [{ labelId: BUG, label: { name: 'Bug' } }] as never[] });
    (labelRepository.countInProject as jest.Mock).mockResolvedValue(1);
    (taskRepository.update as jest.Mock).mockResolvedValue({
      task: { ...mockTask, labels: [{ labelId: IDEA, label: { name: 'Mejora' } }] }, reordered: [],
    });

    await taskService.update('task-1', 'user-1', 'proj-1', { labelIds: [IDEA] });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'task.updated', metadata: { title: 'Fix login bug', changes: { labels: { from: ['Bug'], to: ['Mejora'] } } },
    }));
  });

  it('saves the change even when its entry cannot be saved', async () => {
    setup({ priority: 'LOW' });
    (activityRepository.create as jest.Mock).mockRejectedValueOnce(new Error('Mongo down'));

    await expect(taskService.update('task-1', 'user-1', 'proj-1', { priority: 'HIGH' }))
      .resolves.toEqual(expect.objectContaining({ id: 'task-1' }));
  });

  it('drops assignees who are no longer members when the task is saved', async () => {
    // OUTSIDER was assigned while still a member; the modal sends back every current assignee.
    setup({ assignees: [{ userId: OUTSIDER, user: { name: 'Ex' } }] as never[] });
    (notificationService.send as jest.Mock).mockResolvedValue(undefined);

    await taskService.update('task-1', 'user-1', 'proj-1', { assigneeIds: [OUTSIDER, MEMBER_2] });

    expect(taskRepository.update).toHaveBeenCalledWith('task-1', 'proj-1', expect.objectContaining({ assigneeIds: [MEMBER_2] }), undefined, undefined);
    expect(notifiedUsers()).toEqual([MEMBER_2]);
  });

  it('puts a dropped task where it was dropped, and tells the boards which other tasks shifted', async () => {
    setup({ status: 'TODO' });
    const reordered = [{ id: 'task-1', position: 1 }, { id: 'task-2', position: 2 }];
    (taskRepository.update as jest.Mock).mockResolvedValue({ task: { ...mockTask, status: 'DONE', position: 1 }, reordered });

    await taskService.update('task-1', 'user-1', 'proj-1', { status: 'DONE', position: 1 });

    expect(taskRepository.update).toHaveBeenCalledWith('task-1', 'proj-1', expect.objectContaining({ status: 'DONE' }), undefined, 1);
    expect(realtime.taskUpdated).toHaveBeenCalledWith('proj-1', expect.objectContaining({ id: 'task-1', position: 1 }));
    expect(realtime.tasksReordered).toHaveBeenCalledWith('proj-1', [{ id: 'task-2', position: 2 }]);
  });

  it('sends a task whose status changes to the end of its new column, and leaves the order alone otherwise', async () => {
    setup({ status: 'TODO' });

    await taskService.update('task-1', 'user-1', 'proj-1', { status: 'DONE' });
    expect((taskRepository.update as jest.Mock).mock.calls[0][4]).toBe('end');

    await taskService.update('task-1', 'user-1', 'proj-1', { status: 'TODO', title: 'Otro' });
    expect((taskRepository.update as jest.Mock).mock.calls[1][4]).toBeUndefined();
  });

  it('saves the labels with the rest of the task, once each, and only labels of its project', async () => {
    const LABEL = '00000000-0000-4000-8000-0000000000aa';
    setup();
    (labelRepository.countInProject as jest.Mock).mockResolvedValue(1);

    await taskService.update('task-1', 'user-1', 'proj-1', { labelIds: [LABEL, LABEL] });
    expect(labelRepository.countInProject).toHaveBeenCalledWith([LABEL], 'proj-1');
    expect(taskRepository.update).toHaveBeenCalledWith('task-1', 'proj-1', expect.objectContaining({ labelIds: [LABEL] }), undefined, undefined);

    jest.clearAllMocks();
    setup();
    (labelRepository.countInProject as jest.Mock).mockResolvedValue(0);
    await expect(taskService.update('task-1', 'user-1', 'proj-1', { labelIds: [LABEL] })).rejects.toMatchObject({ statusCode: 400 });
    expect(taskRepository.update).not.toHaveBeenCalled();
  });

  it('reads and writes the task through its project', async () => {
    setup();

    await taskService.update('task-1', 'user-1', 'proj-1', { title: 'Nuevo título' });

    expect(taskRepository.findById).toHaveBeenCalledWith('task-1', 'proj-1');
    expect(taskRepository.update).toHaveBeenCalledWith('task-1', 'proj-1', { title: 'Nuevo título' }, undefined, undefined);
  });

  it('answers 409 and writes nothing when the client edited an older version', async () => {
    setup();

    await expect(taskService.update('task-1', 'user-1', 'proj-1', { title: 'x', expectedUpdatedAt: '2000-01-01T00:00:00.000Z' }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(taskRepository.update).not.toHaveBeenCalled();
  });

  it('sends the saved version to the project\'s open boards, and nothing when the save is refused', async () => {
    setup({ title: 'Saved' });

    await taskService.update('task-1', 'user-1', 'proj-1', { title: 'Saved' });
    expect(realtime.taskUpdated).toHaveBeenCalledWith('proj-1', expect.objectContaining({ id: 'task-1', title: 'Saved' }));

    jest.clearAllMocks();
    setup();
    (taskRepository.update as jest.Mock).mockResolvedValue(null);
    await expect(taskService.update('task-1', 'user-1', 'proj-1', { title: 'x' })).rejects.toMatchObject({ statusCode: 409 });
    expect(realtime.taskUpdated).not.toHaveBeenCalled();
  });

  it('passes the edited version to the repository when it is the current one', async () => {
    setup();

    await taskService.update('task-1', 'user-1', 'proj-1', { title: 'x', expectedUpdatedAt: mockTask.updatedAt.toISOString() });

    expect(taskRepository.update).toHaveBeenCalledWith('task-1', 'proj-1', expect.objectContaining({ title: 'x' }), mockTask.updatedAt, undefined);
  });

  it('answers 409 when the task changed between the check and the write, 404 when it was deleted', async () => {
    setup();
    (taskRepository.update as jest.Mock).mockResolvedValue(null);

    await expect(taskService.update('task-1', 'user-1', 'proj-1', { title: 'x' })).rejects.toMatchObject({ statusCode: 409 });

    (taskRepository.findById as jest.Mock).mockResolvedValueOnce(mockTask).mockResolvedValueOnce(null);
    await expect(taskService.update('task-1', 'user-1', 'proj-1', { title: 'x' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('stores a blank description as none, and logs that it was cleared', async () => {
    setup({ description: 'Texto anterior' as never });

    await taskService.update('task-1', 'user-1', 'proj-1', { description: '   ' });

    expect(taskRepository.update).toHaveBeenCalledWith('task-1', 'proj-1', expect.objectContaining({ description: null }), undefined, undefined);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ changes: expect.objectContaining({ description: { from: 'Texto anterior', to: null } }) }),
    }));
  });

  it('logs a cleared due date as going to none', async () => {
    setup({ dueDate: new Date('2026-12-22T00:00:00.000Z') as never });

    await taskService.update('task-1', 'user-1', 'proj-1', { dueDate: null });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ changes: expect.objectContaining({ dueDate: { from: '2026-12-22', to: null } }) }),
    }));
  });

  it('throws 404 and changes nothing when the task is not in the project', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(taskService.update('task-1', 'user-1', 'proj-2', { title: 'x' }))
      .rejects.toThrow(new AppError('Task not found', 404));
    expect(taskRepository.update).not.toHaveBeenCalled();
    expect(activityRepository.create).not.toHaveBeenCalled();
  });
});

describe('taskService.delete', () => {
  beforeEach(() => jest.clearAllMocks());

  it('deletes a task by archiving it, and logs it', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);
    (taskRepository.archive as jest.Mock).mockResolvedValue(true);
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);

    await taskService.delete('task-1', 'user-1', 'proj-1');

    expect(taskRepository.archive).toHaveBeenCalledWith('task-1', 'proj-1');
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'task.deleted' }));
    expect(realtime.taskDeleted).toHaveBeenCalledWith('proj-1', 'task-1');
  });

  it('throws 404 and deletes nothing when the task is not in the project', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(null);

    await expect(taskService.delete('task-1', 'user-1', 'proj-2')).rejects.toThrow(new AppError('Task not found', 404));
    expect(taskRepository.archive).not.toHaveBeenCalled();
    expect(realtime.taskDeleted).not.toHaveBeenCalled();
  });

  it('answers 404 when someone else deleted it in the meantime', async () => {
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);
    (taskRepository.archive as jest.Mock).mockResolvedValue(false);

    await expect(taskService.delete('task-1', 'user-1', 'proj-1')).rejects.toMatchObject({ statusCode: 404 });
    expect(realtime.taskDeleted).not.toHaveBeenCalled();
  });
});

describe('taskService.restore', () => {
  beforeEach(() => jest.clearAllMocks());

  it('brings the task back to every open board, and logs it', async () => {
    (taskRepository.restore as jest.Mock).mockResolvedValue(true);
    (taskRepository.findById as jest.Mock).mockResolvedValue(mockTask);

    const task = await taskService.restore('task-1', 'user-1', 'proj-1');

    expect(taskRepository.restore).toHaveBeenCalledWith('task-1', 'proj-1');
    expect(realtime.taskCreated).toHaveBeenCalledWith('proj-1', mockTask);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'task.restored', entityId: 'task-1' }));
    expect(task).toBe(mockTask);
  });

  it('answers 404 when there is no deleted task to restore', async () => {
    (taskRepository.restore as jest.Mock).mockResolvedValue(false);

    await expect(taskService.restore('task-1', 'user-1', 'proj-1')).rejects.toMatchObject({ statusCode: 404 });
    expect(realtime.taskCreated).not.toHaveBeenCalled();
  });
});

// ── Several tasks at once (the list's selection) ──────────────────────
const beto = { userId: MEMBER_2, user: { name: 'Beto' } };
const before = (id: string, title: string, patch: Record<string, unknown> = {}) =>
  ({ id, title, status: 'TODO', priority: 'LOW', updatedAt: new Date(), assignees: [], ...patch });
const after = (task: ReturnType<typeof before>, patch: Record<string, unknown> = {}) => ({ ...mockTask, ...task, ...patch });
const entries = () => (activityRepository.createMany as jest.Mock).mock.calls.flatMap((c) => c[0]);

describe('taskService.bulkUpdate', () => {
  const A = before('task-a', 'Login');
  const B = before('task-b', 'Registro', { status: 'DONE', assignees: [beto] });
  const C = before('task-c', 'Pagos');

  beforeEach(() => {
    jest.clearAllMocks();
    withMembers(CREATOR, MEMBER_2, MEMBER_3);
    (userRepository.findById as jest.Mock).mockResolvedValue(mockActor);
  });

  it('changes the tasks in one call, each one once, and sends the boards what changed', async () => {
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({
      before: [A, B],
      tasks: [after(A, { status: 'DONE', position: 3 })],
      reordered: [{ id: 'task-a', position: 3 }, { id: 'task-z', position: 0 }],
    });

    const tasks = await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a', 'task-b', 'task-a'], status: 'DONE' as never });

    expect(taskRepository.bulkUpdate).toHaveBeenCalledWith(['task-a', 'task-b'], 'proj-1', expect.objectContaining({ status: 'DONE' }));
    expect(tasks.map((task) => task.id)).toEqual(['task-a']);
    expect(realtime.taskUpdated).toHaveBeenCalledTimes(1);
    expect(realtime.taskUpdated).toHaveBeenCalledWith('proj-1', expect.objectContaining({ id: 'task-a', status: 'DONE' }));
    // The moved task goes whole; of the others, only the place.
    expect(realtime.tasksReordered).toHaveBeenCalledWith('proj-1', [{ id: 'task-z', position: 0 }]);
  });

  it('logs each task that changed as a change to it alone would, all in one write', async () => {
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({
      before: [A, B],
      tasks: [after(A, { status: 'DONE', priority: 'HIGH' }), after(B, { priority: 'HIGH' })],
      reordered: [],
    });

    await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a', 'task-b'], status: 'DONE' as never, priority: 'HIGH' as never });

    expect(activityRepository.createMany).toHaveBeenCalledTimes(1);
    expect(entries()).toEqual([
      expect.objectContaining({
        action: 'task.status_changed', entityId: 'task-a', userId: CREATOR,
        metadata: { title: 'Login', changes: { status: { from: 'TODO', to: 'DONE' }, priority: { from: 'LOW', to: 'HIGH' } } },
      }),
      expect.objectContaining({
        action: 'task.updated', entityId: 'task-b',
        metadata: { title: 'Registro', changes: { priority: { from: 'LOW', to: 'HIGH' } } },
      }),
    ]);
    expect(activityRepository.create).not.toHaveBeenCalled();
  });

  it('assigns a member: logs it by name, and sends them one notice for all the tasks', async () => {
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({
      before: [A, B, C],
      tasks: [after(A, { assignees: [beto] }), after(C, { assignees: [beto] })],
      reordered: [],
    });

    await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a', 'task-b', 'task-c'], assign: MEMBER_2 });

    expect(entries()).toEqual([
      expect.objectContaining({ action: 'task.assigned', entityId: 'task-a', metadata: { title: 'Login', added: ['Beto'], removed: [] } }),
      expect.objectContaining({ action: 'task.assigned', entityId: 'task-c', metadata: { title: 'Pagos', added: ['Beto'], removed: [] } }),
    ]);
    expect(notificationService.send).toHaveBeenCalledTimes(1);
    expect(notificationService.send).toHaveBeenCalledWith({
      userId: MEMBER_2, type: 'task.assigned', projectId: 'proj-1',
      title: 'Te asignaron 2 tareas',
      body:  'Alex Demo te asignó "Login" y "Pagos"',
    });
  });

  it('names three of the tasks in the notice and counts the rest', async () => {
    const five = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco'].map((title, i) => before(`task-${i}`, title));
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({
      before: five, tasks: five.map((task) => after(task, { assignees: [beto] })), reordered: [],
    });

    await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: five.map((task) => task.id), assign: MEMBER_2 });

    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Te asignaron 5 tareas', body: 'Alex Demo te asignó "Uno", "Dos", "Tres" y 2 más',
    }));
  });

  it('with a single task assigned, the notice is the usual one and opens that task', async () => {
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({ before: [A, B], tasks: [after(A, { assignees: [beto] })], reordered: [] });

    await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a', 'task-b'], assign: MEMBER_2 });

    expect(notifiedUsers()).toEqual([MEMBER_2]);
    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({ title: 'Te asignaron una tarea', taskId: 'task-a' }));
  });

  it('does not notify whoever assigns themselves', async () => {
    const me = { userId: CREATOR, user: { name: 'Alex Demo' } };
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({
      before: [A, C], tasks: [after(A, { assignees: [me] }), after(C, { assignees: [me] })], reordered: [],
    });

    await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a', 'task-c'], assign: CREATOR });

    expect(notificationService.send).not.toHaveBeenCalled();
    expect(entries()).toHaveLength(2);
  });

  it('takes a member off the tasks that have them: logs it, and notifies nobody', async () => {
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({ before: [A, B], tasks: [after(B, { assignees: [] })], reordered: [] });

    await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a', 'task-b'], unassign: MEMBER_2 });

    expect(taskRepository.bulkUpdate).toHaveBeenCalledWith(['task-a', 'task-b'], 'proj-1', expect.objectContaining({ unassign: MEMBER_2 }));
    expect(entries()).toEqual([
      expect.objectContaining({ action: 'task.assigned', entityId: 'task-b', metadata: { title: 'Registro', added: [], removed: ['Beto'] } }),
    ]);
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('refuses to assign someone who is not a member of the project, and writes nothing', async () => {
    await expect(taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a'], assign: OUTSIDER }))
      .rejects.toMatchObject({ statusCode: 400, message: 'Esa persona ya no es miembro del proyecto.' });
    expect(taskRepository.bulkUpdate).not.toHaveBeenCalled();
  });

  it('answers 404, and sends and logs nothing, when one of the tasks is no longer in the project', async () => {
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue(null);

    await expect(taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-a', 'task-b'], priority: 'HIGH' as never }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(realtime.taskUpdated).not.toHaveBeenCalled();
    expect(activityRepository.createMany).not.toHaveBeenCalled();
  });

  it('writes no entry and sends nothing when the tasks already were so', async () => {
    (taskRepository.bulkUpdate as jest.Mock).mockResolvedValue({ before: [B], tasks: [], reordered: [] });

    const tasks = await taskService.bulkUpdate('proj-1', CREATOR, { taskIds: ['task-b'], status: 'DONE' as never });

    expect(tasks).toEqual([]);
    expect(realtime.taskUpdated).not.toHaveBeenCalled();
    expect(activityRepository.createMany).not.toHaveBeenCalled();
  });
});

describe('taskService.bulkDelete', () => {
  beforeEach(() => jest.clearAllMocks());

  it('archives the tasks in one call, takes them off the boards and logs each one', async () => {
    (taskRepository.archiveMany as jest.Mock).mockResolvedValue([{ id: 'task-a', title: 'Login' }, { id: 'task-b', title: 'Registro' }]);

    await taskService.bulkDelete('proj-1', CREATOR, ['task-a', 'task-b', 'task-b']);

    expect(taskRepository.archiveMany).toHaveBeenCalledWith(['task-a', 'task-b'], 'proj-1');
    expect((realtime.taskDeleted as jest.Mock).mock.calls).toEqual([['proj-1', 'task-a'], ['proj-1', 'task-b']]);
    expect(entries()).toEqual([
      expect.objectContaining({ action: 'task.deleted', entityId: 'task-a', metadata: { title: 'Login' } }),
      expect.objectContaining({ action: 'task.deleted', entityId: 'task-b', metadata: { title: 'Registro' } }),
    ]);
  });

  it('answers 404, and logs nothing, when one of them is no longer there', async () => {
    (taskRepository.archiveMany as jest.Mock).mockResolvedValue(null);

    await expect(taskService.bulkDelete('proj-1', CREATOR, ['task-a', 'task-b'])).rejects.toMatchObject({ statusCode: 404 });
    expect(realtime.taskDeleted).not.toHaveBeenCalled();
    expect(activityRepository.createMany).not.toHaveBeenCalled();
  });
});

describe('taskService.bulkRestore', () => {
  beforeEach(() => jest.clearAllMocks());

  it('brings the tasks back to every open board and logs each one', async () => {
    const restored = [after(before('task-a', 'Login')), after(before('task-b', 'Registro'))];
    (taskRepository.restoreMany as jest.Mock).mockResolvedValue(true);
    (taskRepository.findManyByIds as jest.Mock).mockResolvedValue(restored);

    const tasks = await taskService.bulkRestore('proj-1', CREATOR, ['task-a', 'task-b']);

    expect(taskRepository.restoreMany).toHaveBeenCalledWith(['task-a', 'task-b'], 'proj-1');
    expect(realtime.taskCreated).toHaveBeenCalledTimes(2);
    expect(entries().map((entry) => [entry.action, entry.entityId])).toEqual([['task.restored', 'task-a'], ['task.restored', 'task-b']]);
    expect(tasks).toBe(restored);
  });

  it('answers 404, and restores none, when one of them is not deleted any more', async () => {
    (taskRepository.restoreMany as jest.Mock).mockResolvedValue(false);

    await expect(taskService.bulkRestore('proj-1', CREATOR, ['task-a'])).rejects.toMatchObject({ statusCode: 404 });
    expect(taskRepository.findManyByIds).not.toHaveBeenCalled();
    expect(realtime.taskCreated).not.toHaveBeenCalled();
  });
});
