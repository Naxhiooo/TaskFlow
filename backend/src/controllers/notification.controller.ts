import { Request, Response, NextFunction } from 'express';
import { notificationService } from '../services/notification.service';
import { sendSuccess } from '../utils/response.utils';

export const notificationController = {
  getAll: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const limit = 15;
      const skip  = (Math.max(1, Number(req.query['page']) || 1) - 1) * limit;
      const data  = await notificationService.getForUser(req.user!.sub, limit, skip);
      sendSuccess(res, data, 'Notifications retrieved');
    } catch (err) { next(err); }
  },

  markRead: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await notificationService.markRead(req.params['id'], req.user!.sub);
      sendSuccess(res, null, 'Notification marked as read');
    } catch (err) { next(err); }
  },

  markAllRead: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await notificationService.markAllRead(req.user!.sub);
      sendSuccess(res, null, 'All notifications marked as read');
    } catch (err) { next(err); }
  },
};
