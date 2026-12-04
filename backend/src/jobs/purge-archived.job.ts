import { projectRepository } from '../repositories/project.repository';
import { taskRepository } from '../repositories/task.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { activityRepository } from '../repositories/activity.repository';
import { notificationPreferenceRepository } from '../repositories/notification-preference.repository';
import { purgeCutoff } from '../config/archive';
import { logger } from '../utils/logger.utils';
import { DailyJob } from './scheduler';

/**
 * Removes for good what was deleted (archived) more than ARCHIVE_RETENTION_DAYS ago: projects with everything in
 * them, their activity log, their notifications and the settings that named them; and archived tasks with their
 * comments and notifications.
 * Running it twice does no harm.
 */
export const purgeArchived = async (now: Date): Promise<{ projects: number; tasks: number }> => {
  const cutoff = purgeCutoff(now);

  const taskIds = await taskRepository.archivedIdsBefore(cutoff);
  if (taskIds.length) {
    await taskRepository.purge(taskIds);
    await notificationRepository.deleteForTasks(taskIds);
  }

  const projectIds = await projectRepository.archivedIdsBefore(cutoff);
  for (const projectId of projectIds) {
    await projectRepository.delete(projectId);
    await notificationRepository.deleteForProject(projectId);
    await notificationPreferenceRepository.deleteForProject(projectId);
    await activityRepository.deleteForProject(projectId);
  }

  if (taskIds.length || projectIds.length) {
    logger.info(`Purged ${projectIds.length} projects and ${taskIds.length} tasks deleted before ${cutoff.toISOString()}`);
  }
  return { projects: projectIds.length, tasks: taskIds.length };
};

export const purgeArchivedJob: DailyJob = { name: 'purge-archived', run: async (now) => { await purgeArchived(now); } };
