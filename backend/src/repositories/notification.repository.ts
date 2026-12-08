import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.config';
import { ICreateNotificationDto } from '../interfaces/notification.interface';

export const notificationRepository = {
  create: (data: ICreateNotificationDto) =>
    prisma.notification.create({ data: { ...data, metadata: (data.metadata as object) ?? undefined } }),

  findById: (id: string) =>
    prisma.notification.findUnique({ where: { id } }),

  findByUser: (userId: string, limit = 30, skip = 0) =>
    prisma.notification.findMany({
      where:   { userId },
      orderBy: { createdAt: 'desc' },
      take:    limit,
      skip,
    }),

  countByUser: (userId: string) =>
    prisma.notification.count({ where: { userId } }),

  countUnread: (userId: string) =>
    prisma.notification.count({ where: { userId, read: false } }),

  markRead: (id: string, userId: string) =>
    prisma.notification.updateMany({ where: { id, userId }, data: { read: true } }),

  markAllRead: (userId: string) =>
    prisma.notification.updateMany({ where: { userId, read: false }, data: { read: true } }),

  /** A purged project's notifications, and those of purged tasks. */
  deleteForProject: (projectId: string) =>
    prisma.notification.deleteMany({ where: { projectId } }),

  deleteForTasks: (taskIds: string[]) =>
    prisma.notification.deleteMany({ where: { taskId: { in: taskIds } } }),

  existsForInvitation: async (invitationId: string): Promise<boolean> =>
    (await prisma.notification.count({
      where: { type: 'project.invited', metadata: { path: ['invitationId'], equals: invitationId } },
    })) > 0,

  /** The invitee's notification of an invitation that was cancelled (in the caller's transaction, when it gives one). */
  deleteForInvitation: (invitationId: string, db: Prisma.TransactionClient = prisma) =>
    db.notification.deleteMany({
      where: { type: 'project.invited', metadata: { path: ['invitationId'], equals: invitationId } },
    }),
};
