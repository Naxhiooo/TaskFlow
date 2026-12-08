import { prisma } from '../config/database.config';
import { taskRepository } from '../repositories/task.repository';
import { commentRepository } from '../repositories/comment.repository';
import { labelRepository } from '../repositories/label.repository';
import { userRepository } from '../repositories/user.repository';

// The repositories are the last guard for project isolation: these tests pin the parent scope of every
// query that takes the ID of a single task, comment or label.

// ── Mocks ──────────────────────────────────────────────────────────────
// Task updates run in a transaction: $transaction calls the callback with the same mocked client.
jest.mock('../config/database.config', () => {
  const prisma = {
    task: {
      findFirst: jest.fn(), findFirstOrThrow: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn(),
      update: jest.fn(), updateMany: jest.fn(), delete: jest.fn(),
    },
    taskAssignee: { deleteMany: jest.fn(), createMany: jest.fn() },
    comment:      { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), delete: jest.fn(), groupBy: jest.fn().mockResolvedValue([]) },
    label:        { findFirst: jest.fn(), count: jest.fn(), update: jest.fn(), delete: jest.fn() },
    taskLabel:    { deleteMany: jest.fn(), createMany: jest.fn() },
    refreshToken: { deleteMany: jest.fn(), create: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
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
describe('userRepository refresh tokens', () => {
  beforeEach(() => jest.clearAllMocks());

  it('rotates a refresh token only if it is still stored and valid', async () => {
    (prisma.refreshToken.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
    const expiresAt = new Date('2030-01-01T00:00:00Z');

    await expect(userRepository.rotateRefreshToken('old', 'user-1', 'new', expiresAt)).resolves.toBe(true);

    expect(whereOf(prisma.refreshToken.deleteMany)).toEqual({ token: 'old', userId: 'user-1', expiresAt: { gt: expect.any(Date) } });
    expect(prisma.refreshToken.create).toHaveBeenCalledWith({ data: { userId: 'user-1', token: 'new', expiresAt } });
  });

  it('stores no new token when the old one was already used', async () => {
    (prisma.refreshToken.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });

    await expect(userRepository.rotateRefreshToken('old', 'user-1', 'new', new Date())).resolves.toBe(false);
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('never deletes with a missing or non-string token (deleteMany would match every row)', async () => {
    for (const token of [undefined, '', { not: '' }]) {
      await expect(userRepository.deleteRefreshToken(token)).resolves.toEqual({ count: 0 });
    }
    expect(prisma.refreshToken.deleteMany).not.toHaveBeenCalled();
  });
});

describe('taskRepository', () => {
  it('finds a task only within its project', async () => {
    await taskRepository.findById(TASK, PROJECT);
    // A deleted (archived) task is not found either.
    expect(whereOf(prisma.task.findFirst)).toEqual({ id: TASK, projectId: PROJECT, archivedAt: null });
  });

  it('updates a task only within its project', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });

    await taskRepository.update(TASK, PROJECT, { title: 'x' });

    expect(whereOf(prisma.task.updateMany)).toEqual({ id: TASK, projectId: PROJECT, archivedAt: null });
    expect(whereOf(prisma.task.findFirst)).toEqual({ id: TASK, projectId: PROJECT, archivedAt: null });
  });

  it('with the version the client edited, only writes if the task is still that version', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    const version = new Date('2026-11-29T12:00:00.123Z');

    await taskRepository.update(TASK, PROJECT, { title: 'x' }, version);

    const { where, data } = (prisma.task.updateMany as jest.Mock).mock.calls[0][0];
    expect(where).toEqual({ id: TASK, projectId: PROJECT, archivedAt: null, updatedAt: { gte: version, lt: new Date(version.getTime() + 1) } });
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

  it('replaces the labels in the same transaction', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });

    await taskRepository.update(TASK, PROJECT, { labelIds: [LABEL] });

    expect(prisma.taskLabel.deleteMany).toHaveBeenCalledWith({ where: { taskId: TASK } });
    expect(prisma.taskLabel.createMany).toHaveBeenCalledWith({ data: [{ taskId: TASK, labelId: LABEL }] });
  });

  it('numbers the column again around a moved task, in one statement, and says which tasks shifted', async () => {
    jest.clearAllMocks();
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.task.findFirstOrThrow as jest.Mock).mockResolvedValue({ status: 'DONE' });
    // The rest of the column, in order. Two of them shared a position: the order breaks the tie.
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([{ id: 'a', position: 0 }, { id: 'b', position: 1 }, { id: 'c', position: 1 }]);
    (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: TASK, position: 1 });

    const result = await taskRepository.update(TASK, PROJECT, { status: 'DONE' }, undefined, 1);

    expect((prisma.task.findMany as jest.Mock).mock.calls[0][0]).toEqual({
      where: { projectId: PROJECT, status: 'DONE', archivedAt: null, id: { notIn: [TASK] } },
      select: { id: true, position: true },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const [lock, renumber] = (prisma.$executeRaw as jest.Mock).mock.calls;
    expect(lock.slice(1)).toEqual([`taskflow:column:${PROJECT}:DONE`]);
    expect(renumber.slice(1)).toEqual([[TASK, 'b', 'c'], [1, 2, 3]]);
    expect(result!.reordered).toEqual([{ id: TASK, position: 1 }, { id: 'b', position: 2 }, { id: 'c', position: 3 }]);
    expect(result!.task).toEqual({ id: TASK, position: 1, _count: { comments: 0 } });
  });

  it('puts a new task at the end of its column', async () => {
    jest.clearAllMocks();
    (prisma.task.findFirst as jest.Mock).mockResolvedValue({ position: 4 });
    (prisma.task.create as jest.Mock).mockResolvedValue({ id: TASK });

    await taskRepository.create(PROJECT, 'u-1', { title: 'Nueva', status: 'IN_REVIEW' });

    expect((prisma.$executeRaw as jest.Mock).mock.calls[0].slice(1)).toEqual([`taskflow:column:${PROJECT}:IN_REVIEW`]);
    expect((prisma.task.create as jest.Mock).mock.calls[0][0].data).toMatchObject({ status: 'IN_REVIEW', position: 5 });
  });

  it('counts the comments of the tasks it reads, and only of those', async () => {
    jest.clearAllMocks();
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([{ id: 't-1' }, { id: 't-2' }]);
    (prisma.comment.groupBy as jest.Mock).mockResolvedValueOnce([{ taskId: 't-2', _count: { _all: 3 } }]);

    const tasks = await taskRepository.findByProject(PROJECT);

    expect((prisma.comment.groupBy as jest.Mock).mock.calls[0][0]).toEqual({
      by: ['taskId'], where: { taskId: { in: ['t-1', 't-2'] } }, _count: { _all: true },
    });
    expect(tasks.map((task) => task._count)).toEqual([{ comments: 0 }, { comments: 3 }]);
  });

  it('deletes (archives) a task only within its project, and only once', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });

    expect(await taskRepository.archive(TASK, PROJECT)).toBe(true);
    expect((prisma.task.updateMany as jest.Mock).mock.calls.at(-1)[0].where).toEqual({ id: TASK, projectId: PROJECT, archivedAt: null });
  });

  it('restores only a deleted task of the project', async () => {
    (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

    expect(await taskRepository.restore(TASK, PROJECT)).toBe(false);
    expect((prisma.task.updateMany as jest.Mock).mock.calls.at(-1)[0].where).toEqual({ id: TASK, projectId: PROJECT, archivedAt: { not: null } });
  });
});

describe('taskRepository — lists across tasks', () => {
  const USER = '66666666-6666-4666-8666-666666666666';

  beforeEach(() => jest.clearAllMocks());

  it('lists as "my tasks" only open tasks assigned to the user, in projects they are a member of', async () => {
    await taskRepository.findOpenAssignedTo(USER);

    expect(whereOf(prisma.task.findMany)).toEqual({
      status: { not: 'DONE' },
      archivedAt: null,
      assignees: { some: { userId: USER } },
      project: { archivedAt: null, members: { some: { userId: USER } } },
    });
  });

  it('searches with the words of the search, and shows only the tasks that matched', async () => {
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ id: TASK }]);

    await taskRepository.findByProject(PROJECT, { search: '  diseño  login ' });

    const [, projectId, everyWord] = (prisma.$queryRaw as jest.Mock).mock.calls[0];
    expect(projectId).toBe(PROJECT);
    // Each word, in the title or the description; blank space is not a word.
    expect(everyWord.values).toEqual(['%diseño%', '%diseño%', '%login%', '%login%']);
    expect(everyWord.sql).toContain('unaccent(lower(title))');
    expect(whereOf(prisma.task.findMany)).toEqual({ projectId: PROJECT, archivedAt: null, id: { in: [TASK] } });
  });

  it('does not search for a blank search', async () => {
    await taskRepository.findByProject(PROJECT, { search: '   ' });

    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(whereOf(prisma.task.findMany)).toEqual({ projectId: PROJECT, archivedAt: null });
  });

  it('reads several tasks again only within their project', async () => {
    await taskRepository.findManyByIds([TASK], PROJECT);

    expect(whereOf(prisma.task.findMany)).toEqual({ id: { in: [TASK] }, projectId: PROJECT, archivedAt: null });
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
