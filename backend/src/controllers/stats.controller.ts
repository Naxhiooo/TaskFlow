import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database.config';
import { sendSuccess } from '../utils/response.utils';
import { activityRepository } from '../repositories/activity.repository';
import { addDays, dayIn, dayOf, daysBetween, timeZoneOrUtc } from '../utils/date.utils';

const DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * DAY_MS;
/** The weekly trend covers the last eight weeks. */
const WEEKS = 8;
/** "Due soon": from today through the next 7 days, as in the dashboard's "Mis tareas". */
const SOON_DAYS = 7;

type FlowEntry = {
  action: string;
  entityId: string;
  createdAt: Date;
  metadata?: { status?: unknown; changes?: { status?: { to?: unknown } } };
};

/** An activity entry that took a task to DONE (or created it there). */
const completes = (entry: FlowEntry): boolean =>
  (entry.action === 'task.status_changed' && entry.metadata?.changes?.status?.to === 'DONE')
  || ((entry.action === 'task.created' || entry.action === 'task.status_changed') && entry.metadata?.status === 'DONE');

/**
 * Tasks created and tasks completed per week, oldest week first. Weeks run back from today in the user's time
 * zone, today being the last day of the last one. A task completed twice in one week counts once.
 */
const weeklyFlow = (entries: FlowEntry[], today: string, timeZone: string) => {
  const firstDay = addDays(today, -(WEEKS * 7 - 1));
  const weeks = Array.from({ length: WEEKS }, (_, i) => ({
    start: addDays(firstDay, i * 7), end: addDays(firstDay, i * 7 + 6), created: 0, completed: 0,
  }));
  const completedInWeek = new Set<string>();
  for (const entry of entries) {
    const week = Math.floor(daysBetween(firstDay, dayIn(new Date(entry.createdAt), timeZone)) / 7);
    if (week < 0 || week >= WEEKS) continue;
    if (entry.action === 'task.created') weeks[week].created++;
    const key = `${week}:${entry.entityId}`;
    if (completes(entry) && !completedInWeek.has(key)) {
      completedInWeek.add(key);
      weeks[week].completed++;
    }
  }
  return weeks;
};

export const statsController = {
  getProjectStats: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { projectId } = req.params;
      // Today is the user's (?tz=, their time zone): due dates are calendar days, and so are the trend's weeks.
      const timeZone = timeZoneOrUtc(req.query['tz']);
      const today = dayIn(new Date(), timeZone);
      const soonUntil = addDays(today, SOON_DAYS);

      const [tasks, members, flow] = await Promise.all([
        prisma.task.findMany({
          where: { projectId, archivedAt: null },
          include: { assignees: { include: { user: { select: { id: true, name: true, avatarUrl: true } } } } },
        }),
        prisma.projectMember.findMany({
          where: { projectId },
          include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        }),
        // A day more than the trend needs: which day an entry falls on depends on the time zone.
        activityRepository.taskFlowSince(projectId, new Date(Date.now() - (WEEKS * 7 + 1) * DAY_MS)),
      ]);

      // Tasks by status
      const tasksByStatus: Record<string, number> = {};
      // Tasks by priority
      const tasksByPriority: Record<string, number> = {};

      for (const task of tasks) {
        tasksByStatus[task.status]     = (tasksByStatus[task.status]     ?? 0) + 1;
        tasksByPriority[task.priority] = (tasksByPriority[task.priority] ?? 0) + 1;
      }

      // Open tasks past their due day, and open tasks due from today through the next 7 days.
      const dueDay = (task: (typeof tasks)[number]) => (task.status !== 'DONE' && task.dueDate ? dayOf(task.dueDate) : null);
      const isOverdue = (task: (typeof tasks)[number]) => { const day = dueDay(task); return !!day && day < today; };
      const isDueSoon = (task: (typeof tasks)[number]) => { const day = dueDay(task); return !!day && day >= today && day <= soonUntil; };

      // Completed in the last 7 days: DONE now and moved there (or created there) within the window. The
      // activity log says when; updatedAt would also count any later edit or move of a finished task.
      const doneIds = tasks.filter((task) => task.status === 'DONE').map((task) => task.id);
      const completedLast7Days = (await activityRepository.completedTaskIdsSince(
        projectId, doneIds, new Date(Date.now() - SEVEN_DAYS_MS),
      )).length;

      // Workload per member
      const workloadMap: Record<string, { name: string; avatarUrl: string | null; activeTasks: number; totalTasks: number; overdueTasks: number }> = {};
      for (const m of members) {
        workloadMap[m.userId] = { name: m.user.name, avatarUrl: m.user.avatarUrl, activeTasks: 0, totalTasks: 0, overdueTasks: 0 };
      }

      for (const task of tasks) {
        for (const assignee of task.assignees) {
          if (workloadMap[assignee.userId]) {
            workloadMap[assignee.userId].totalTasks++;
            if (task.status !== 'DONE') workloadMap[assignee.userId].activeTasks++;
            if (isOverdue(task)) workloadMap[assignee.userId].overdueTasks++;
          }
        }
      }

      const memberWorkload = Object.entries(workloadMap)
        .map(([userId, data]) => ({ userId, ...data }))
        .sort((a, b) => b.activeTasks - a.activeTasks);

      sendSuccess(res, {
        today,
        totalTasks: tasks.length,
        completedLast7Days,
        overdueTasks: tasks.filter(isOverdue).length,
        dueSoonTasks: tasks.filter(isDueSoon).length,
        tasksByStatus,
        tasksByPriority,
        memberWorkload,
        weekly: weeklyFlow(flow as FlowEntry[], today, timeZone),
      });
    } catch (err) { next(err); }
  },
};
