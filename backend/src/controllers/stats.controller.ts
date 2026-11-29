import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database.config';
import { sendSuccess } from '../utils/response.utils';
import { activityRepository } from '../repositories/activity.repository';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const statsController = {
  getProjectStats: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { projectId } = req.params;

      const [tasks, members] = await Promise.all([
        prisma.task.findMany({
          where: { projectId },
          include: { assignees: { include: { user: { select: { id: true, name: true, avatarUrl: true } } } } },
        }),
        prisma.projectMember.findMany({
          where: { projectId },
          include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        }),
      ]);

      // Tasks by status
      const tasksByStatus: Record<string, number> = {};
      // Tasks by priority
      const tasksByPriority: Record<string, number> = {};

      for (const task of tasks) {
        tasksByStatus[task.status]     = (tasksByStatus[task.status]     ?? 0) + 1;
        tasksByPriority[task.priority] = (tasksByPriority[task.priority] ?? 0) + 1;
      }

      // Completed in the last 7 days: DONE now and moved there (or created there) within the window. The
      // activity log says when; updatedAt would also count any later edit or move of a finished task.
      const doneIds = tasks.filter((task) => task.status === 'DONE').map((task) => task.id);
      const completedLast7Days = (await activityRepository.completedTaskIdsSince(
        projectId, doneIds, new Date(Date.now() - SEVEN_DAYS_MS),
      )).length;

      // Workload per member
      const workloadMap: Record<string, { name: string; avatarUrl: string | null; activeTasks: number; totalTasks: number }> = {};
      for (const m of members) {
        workloadMap[m.userId] = { name: m.user.name, avatarUrl: m.user.avatarUrl, activeTasks: 0, totalTasks: 0 };
      }

      for (const task of tasks) {
        for (const assignee of task.assignees) {
          if (workloadMap[assignee.userId]) {
            workloadMap[assignee.userId].totalTasks++;
            if (task.status !== 'DONE') workloadMap[assignee.userId].activeTasks++;
          }
        }
      }

      const memberWorkload = Object.entries(workloadMap)
        .map(([userId, data]) => ({ userId, ...data }))
        .sort((a, b) => b.activeTasks - a.activeTasks);

      sendSuccess(res, {
        totalTasks: tasks.length,
        completedLast7Days,
        tasksByStatus,
        tasksByPriority,
        memberWorkload,
      });
    } catch (err) { next(err); }
  },
};
