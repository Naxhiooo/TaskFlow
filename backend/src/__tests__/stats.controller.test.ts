import { Request, Response } from 'express';
import { statsController } from '../controllers/stats.controller';
import { prisma } from '../config/database.config';
import { activityRepository } from '../repositories/activity.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/database.config', () => ({
  prisma: { task: { findMany: jest.fn() }, projectMember: { findMany: jest.fn() } },
}));
jest.mock('../repositories/activity.repository', () => ({
  activityRepository: { completedTaskIdsSince: jest.fn(), taskFlowSince: jest.fn() },
}));

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const task = (id: string, status: string, due: string | null = null, assignees: string[] = []) => ({
  id, status, priority: 'MEDIUM', dueDate: due ? day(due) : null, assignees: assignees.map((userId) => ({ userId })),
});
const member = (userId: string) => ({ userId, user: { id: userId, name: userId, avatarUrl: null } });

const getStats = async (query: Record<string, unknown> = {}) => {
  const json = jest.fn();
  const res = { status: jest.fn(() => ({ json })) } as unknown as Response;
  const next = jest.fn();
  await statsController.getProjectStats({ params: { projectId: 'project-1' }, query } as unknown as Request, res, next);
  return { data: json.mock.calls[0]?.[0]?.data, next };
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('statsController.getProjectStats', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.projectMember.findMany as jest.Mock).mockResolvedValue([]);
    (activityRepository.completedTaskIdsSince as jest.Mock).mockResolvedValue([]);
    (activityRepository.taskFlowSince as jest.Mock).mockResolvedValue([]);
  });

  afterEach(() => jest.useRealTimers());

  it('counts as completed in the last 7 days only DONE tasks the activity log saw completed in that window', async () => {
    (prisma.task.findMany as jest.Mock).mockResolvedValue([task('t1', 'DONE'), task('t2', 'DONE'), task('t3', 'TODO')]);
    (activityRepository.completedTaskIdsSince as jest.Mock).mockResolvedValue(['t1']);

    const { data, next } = await getStats();

    expect(next).not.toHaveBeenCalled();
    expect(data.completedLast7Days).toBe(1);
    expect(data.tasksByStatus).toEqual({ DONE: 2, TODO: 1 });
    const [projectId, ids, since] = (activityRepository.completedTaskIdsSince as jest.Mock).mock.calls[0];
    expect(projectId).toBe('project-1');
    expect(ids).toEqual(['t1', 't2']);
    expect(Date.now() - since.getTime()).toBeGreaterThanOrEqual(7 * 24 * 60 * 60 * 1000 - 1000);
    expect(Date.now() - since.getTime()).toBeLessThan(7 * 24 * 60 * 60 * 1000 + 60_000);
  });

  describe('overdue and due soon, on the user\'s own calendar', () => {
    // 2 a.m. on December 1 in UTC is still 11 p.m. on November 30 in Santiago (UTC-3 in summer).
    beforeEach(() => {
      jest.useFakeTimers({ now: new Date('2026-12-01T02:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      (prisma.task.findMany as jest.Mock).mockResolvedValue([
        task('due-today-there', 'TODO', '2026-11-30', ['ana']),
        task('late', 'IN_PROGRESS', '2026-11-20', ['ana', 'beto']),
        task('done-late', 'DONE', '2026-11-01', ['beto']),
        task('in-7-days', 'TODO', '2026-12-07'),
        task('in-9-days', 'TODO', '2026-12-09'),
        task('no-date', 'BACKLOG'),
      ]);
      (prisma.projectMember.findMany as jest.Mock).mockResolvedValue([member('ana'), member('beto')]);
    });

    it('counts open tasks past their day as overdue, and those due from today through 7 days as due soon', async () => {
      const { data } = await getStats({ tz: 'America/Santiago' });

      expect(data.today).toBe('2026-11-30');
      expect(data.overdueTasks).toBe(1);
      expect(data.dueSoonTasks).toBe(2);
    });

    it('counts each member\'s overdue tasks', async () => {
      const { data } = await getStats({ tz: 'America/Santiago' });

      const overdueOf = (userId: string) => data.memberWorkload.find((m: { userId: string }) => m.userId === userId).overdueTasks;
      expect(overdueOf('ana')).toBe(1);
      expect(overdueOf('beto')).toBe(1);
    });

    it('uses UTC without a time zone, or with one it does not know', async () => {
      for (const query of [{}, { tz: 'Mars/Olympus_Mons' }, { tz: ['America/Santiago'] }]) {
        const { data } = await getStats(query);

        expect(data.today).toBe('2026-12-01');
        expect(data.overdueTasks).toBe(2);
        expect(data.dueSoonTasks).toBe(1);
      }
    });
  });

  describe('the weekly trend', () => {
    const entry = (action: string, entityId: string, at: string, metadata: Record<string, unknown> = {}) =>
      ({ action, entityId, createdAt: new Date(at), metadata });

    beforeEach(() => {
      jest.useFakeTimers({ now: new Date('2026-12-01T02:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      (prisma.task.findMany as jest.Mock).mockResolvedValue([]);
      (activityRepository.taskFlowSince as jest.Mock).mockResolvedValue([
        entry('task.created', 'a', '2026-11-30T12:00:00Z'),
        // 10 p.m. on November 30 in Santiago: still the last week there.
        entry('task.created', 'b', '2026-12-01T01:00:00Z'),
        entry('task.status_changed', 'c', '2026-11-25T12:00:00Z', { changes: { status: { from: 'TODO', to: 'DONE' } } }),
        // Completed again the same week: counted once.
        entry('task.status_changed', 'c', '2026-11-26T12:00:00Z', { changes: { status: { from: 'TODO', to: 'DONE' } } }),
        // 11 p.m. on November 23 in Santiago: the week before.
        entry('task.created', 'd', '2026-11-24T02:00:00Z'),
        entry('task.status_changed', 'e', '2026-11-17T12:00:00Z', { previousStatus: 'TODO', status: 'DONE' }),
        entry('task.created', 'f', '2026-11-10T12:00:00Z', { status: 'DONE' }),
        // Before the first week.
        entry('task.created', 'g', '2026-10-05T12:00:00Z'),
      ]);
    });

    it('counts the tasks created and completed in each of the last 8 weeks, ending today', async () => {
      const { data } = await getStats({ tz: 'America/Santiago' });

      expect(data.weekly).toHaveLength(8);
      expect(data.weekly[0]).toEqual({ start: '2026-10-06', end: '2026-10-12', created: 0, completed: 0 });
      expect(data.weekly[5]).toEqual({ start: '2026-11-10', end: '2026-11-16', created: 1, completed: 1 });
      expect(data.weekly[6]).toEqual({ start: '2026-11-17', end: '2026-11-23', created: 1, completed: 1 });
      expect(data.weekly[7]).toEqual({ start: '2026-11-24', end: '2026-11-30', created: 2, completed: 1 });
      const [projectId, since] = (activityRepository.taskFlowSince as jest.Mock).mock.calls[0];
      expect(projectId).toBe('project-1');
      expect(since.toISOString()).toBe('2026-10-05T02:00:00.000Z');
    });
  });
});
