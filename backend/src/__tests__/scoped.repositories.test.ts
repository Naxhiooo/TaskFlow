import { prisma } from '../config/database.config';
import { taskRepository } from '../repositories/task.repository';
import { commentRepository } from '../repositories/comment.repository';
import { labelRepository } from '../repositories/label.repository';

// The repositories are the last guard for project isolation: these tests pin the parent scope of every
// query that takes the ID of a single task, comment or label.

// ── Mocks ──────────────────────────────────────────────────────────────
// Task updates run in a transaction: $transaction calls the callback with the same mocked client.
jest.mock('../config/database.config', () => {
  const prisma = {
    task:         { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn(), delete: jest.fn() },
    taskAssignee: { deleteMany: jest.fn(), createMany: jest.fn() },
    comment:      { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), delete: jest.fn() },
    label:        { findFirst: jest.fn(), count: jest.fn(), update: jest.fn(), delete: jest.fn() },
    taskLabel:    { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma));
  return { prisma };
});

const PROJECT = '11111111-1111-4111-8111-111111111111';
const TASK    = '33333333-3333-4333-8333-333333333333';
const LABEL   = '44444444-4444-4444-8444-444444444444';
const COMMENT = '55555555-5555-4555-8555-555555555555';

const whereOf = (fn: unknown) => (fn as jest.Mock).mock.calls[0][0].where;

// ── Tests ──────────────────────────────────────────────────────────────
describe('taskRepository', () => {
  it('finds a task only within its project', async () => {
    await taskRepository.findById(TASK, PROJECT);
    expect(whereOf(prisma.task.findFirst)).toEqual({ id: TASK, projectId: PROJECT });
  });

  it('updates a task only within its project', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });

    await taskRepository.update(TASK, PROJECT, { title: 'x' });

    expect(whereOf(prisma.task.updateMany)).toEqual({ id: TASK, projectId: PROJECT });
    expect(whereOf(prisma.task.findFirst)).toEqual({ id: TASK, projectId: PROJECT });
  });

  it('with the version the client edited, only writes if the task is still that version', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    const version = new Date('2026-11-29T12:00:00.123Z');

    await taskRepository.update(TASK, PROJECT, { title: 'x' }, version);

    const { where, data } = (prisma.task.updateMany as jest.Mock).mock.calls[0][0];
    expect(where).toEqual({ id: TASK, projectId: PROJECT, updatedAt: { gte: version, lt: new Date(version.getTime() + 1) } });
    expect(data.updatedAt.getTime()).toBeGreaterThan(version.getTime());
  });

  it('writes nothing else and returns null when the task changed meanwhile', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

    await expect(taskRepository.update(TASK, PROJECT, { assigneeIds: [] }, new Date())).resolves.toBeNull();
    expect(prisma.taskAssignee.deleteMany).not.toHaveBeenCalled();
  });

  it('replaces the assignees in the same transaction', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });

    await taskRepository.update(TASK, PROJECT, { assigneeIds: ['u-1', 'u-2'] });

    expect(prisma.taskAssignee.deleteMany).toHaveBeenCalledWith({ where: { taskId: TASK } });
    expect(prisma.taskAssignee.createMany).toHaveBeenCalledWith({ data: [{ taskId: TASK, userId: 'u-1' }, { taskId: TASK, userId: 'u-2' }] });
  });

  it('deletes a task only within its project', async () => {
    await taskRepository.delete(TASK, PROJECT);
    expect(whereOf(prisma.task.delete)).toEqual({ id: TASK, projectId: PROJECT });
  });
});

describe('commentRepository', () => {
  it("finds a comment only on its task, and only when the task is in the project", async () => {
    await commentRepository.findById(COMMENT, TASK, PROJECT);
    expect(whereOf(prisma.comment.findFirst)).toEqual({ id: COMMENT, taskId: TASK, task: { projectId: PROJECT } });
  });

  it('lists comments only when the task is in the project', async () => {
    await commentRepository.findByTask(TASK, PROJECT);
    expect(whereOf(prisma.comment.findMany)).toEqual({ taskId: TASK, task: { projectId: PROJECT } });
  });

  it('updates and deletes a comment only on its task', async () => {
    await commentRepository.update(COMMENT, TASK, 'x');
    await commentRepository.delete(COMMENT, TASK);
    expect(whereOf(prisma.comment.update)).toEqual({ id: COMMENT, taskId: TASK });
    expect(whereOf(prisma.comment.delete)).toEqual({ id: COMMENT, taskId: TASK });
  });
});

describe('labelRepository', () => {
  it('finds, updates and deletes a label only within its project', async () => {
    await labelRepository.findById(LABEL, PROJECT);
    await labelRepository.update(LABEL, PROJECT, 'nombre', '#000000');
    await labelRepository.delete(LABEL, PROJECT);
    expect(whereOf(prisma.label.findFirst)).toEqual({ id: LABEL, projectId: PROJECT });
    expect(whereOf(prisma.label.update)).toEqual({ id: LABEL, projectId: PROJECT });
    expect(whereOf(prisma.label.delete)).toEqual({ id: LABEL, projectId: PROJECT });
  });

  it('counts only the labels of the project', async () => {
    await labelRepository.countInProject([LABEL], PROJECT);
    expect(whereOf(prisma.label.count)).toEqual({ id: { in: [LABEL] }, projectId: PROJECT });
  });

  it('takes a label off a task only when the task is in the project', async () => {
    await labelRepository.removeFromTask(TASK, LABEL, PROJECT);
    expect(whereOf(prisma.taskLabel.deleteMany)).toEqual({ taskId: TASK, labelId: LABEL, task: { projectId: PROJECT } });
  });
});
