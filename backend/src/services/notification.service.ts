import { notificationRepository } from '../repositories/notification.repository';
import { getIo } from '../config/io.config';
import { ICreateNotificationDto } from '../interfaces/notification.interface';

export const notificationService = {
  send: async (dto: ICreateNotificationDto) => {
    const notification = await notificationRepository.create(dto);
    getIo()?.to(`user:${dto.userId}`).emit('notification', notification as any);
    return notification;
  },

  getForUser: async (userId: string, limit = 30, skip = 0) => {
    const [items, total] = await Promise.all([
      notificationRepository.findByUser(userId, limit, skip),
      notificationRepository.countByUser(userId),
    ]);
    return { items, total, hasMore: skip + items.length < total };
  },

  countUnread: (userId: string) =>
    notificationRepository.countUnread(userId),

  markRead: (id: string, userId: string) =>
    notificationRepository.markRead(id, userId),

  markAllRead: (userId: string) =>
    notificationRepository.markAllRead(userId),
};
