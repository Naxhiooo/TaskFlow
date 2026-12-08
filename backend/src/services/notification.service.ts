import { notificationRepository } from '../repositories/notification.repository';
import { projectRepository } from '../repositories/project.repository';
import { notificationPreferenceService } from './notification-preference.service';
import { getIo } from '../config/io.config';
import { logger } from '../utils/logger.utils';
import { ICreateNotificationDto, INotification } from '../interfaces/notification.interface';

type StoredNotification = Awaited<ReturnType<typeof notificationRepository.create>>;

/** An invitation reaches someone who is not a member yet: it carries the project's name itself. */
const invitedProjectName = (n: StoredNotification): string | null => {
  if (n.type !== 'project.invited' || !n.metadata || typeof n.metadata !== 'object' || Array.isArray(n.metadata)) return null;
  const name = n.metadata['projectName'];
  return typeof name === 'string' ? name : null;
};

/**
 * The bell shows the name of each notification's project, read now (so a renamed project shows its new
 * name), and only for projects the user is still a member of: for any other project it is null, and the bell
 * does not offer to open it.
 */
const withProjectNames = async (userId: string, items: StoredNotification[]) => {
  const ids = [...new Set(items.flatMap((n) => (n.projectId ? [n.projectId] : [])))];
  const names = new Map((await projectRepository.findNamesForMember(userId, ids)).map((p) => [p.id, p.name]));
  return items.map((n) => ({
    ...n,
    projectName: (n.projectId ? names.get(n.projectId) : undefined) ?? invitedProjectName(n),
  }));
};

export const notificationService = {
  /**
   * To the bell, unless the user turned that type, or that project, off (notification-preference.service). It follows
   * a change already saved: one that fails is logged and answers null, and the change still succeeds.
   */
  send: async (dto: ICreateNotificationDto) => {
    try {
      if (!(await notificationPreferenceService.wants(dto.userId, dto.type, dto.projectId, 'inApp'))) return null;
      return await notificationService.deliver(dto);
    } catch (err) {
      logger.error('Notification failed after the change was saved', {
        type: dto.type, error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  /** Without looking at the settings: for a caller that already did (the reminders job reads them once per person). */
  deliver: async (dto: ICreateNotificationDto) => {
    const [notification] = await withProjectNames(dto.userId, [await notificationRepository.create(dto)]);
    getIo()?.to(`user:${dto.userId}`).emit('notification', notification as unknown as INotification);
    return notification;
  },

  getForUser: async (userId: string, limit = 30, skip = 0) => {
    const [items, total] = await Promise.all([
      notificationRepository.findByUser(userId, limit, skip),
      notificationRepository.countByUser(userId),
    ]);
    return { items: await withProjectNames(userId, items), total, hasMore: skip + items.length < total };
  },

  countUnread: (userId: string) =>
    notificationRepository.countUnread(userId),

  markRead: (id: string, userId: string) =>
    notificationRepository.markRead(id, userId),

  markAllRead: (userId: string) =>
    notificationRepository.markAllRead(userId),
};
