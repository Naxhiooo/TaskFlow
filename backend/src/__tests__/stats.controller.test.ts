import { Request, Response } from 'express';
import { statsController } from '../controllers/stats.controller';
import { prisma } from '../config/database.config';
import { activityRepository } from '../repositories/activity.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/database.config', () => ({
  prisma: { task: { findMany: jest.fn() }, projectMember: { findMany: jest.fn() } },
}));
jest.mock('../repositories/activity.repository', () => ({
  activityRepository: { completedTaskIdsSince: jest.fn() },
}));

const task = (id: string, status: string) => ({ id, status, priority: 'MEDIUM', assignees: [] });

const getStats = async () => {
  const json = jest.fn();
  const res = { status: jest.fn(() => ({ json })) } as unknown as Response;
  const next = jest.fn();
  await statsController.getProjectStats({ params: { projectId: 'project-1' } } as unknown as Request, res, next);
  return { data: json.mock.calls[0]?.[0]?.data, next };
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('statsController.getProjectStats', () => {
  beforeEach(() => jest.clearAllMocks());

  it('counts as completed in the last 7 days only DONE tasks the activity log saw completed in that window', async () => {
    (prisma.task.findMany as jest.Mock).mockResolvedValue([task('t1', 'DONE'), task('t2', 'DONE'), task('t3', 'TODO')]);
    (prisma.projectMember.findMany as jest.Mock).mockResolvedValue([]);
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
});
