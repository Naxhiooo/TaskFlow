import { Request, Response, NextFunction } from 'express';
import { userService } from '../services/user.service';
import { userRepository } from '../repositories/user.repository';
import { sendSuccess } from '../utils/response.utils';
import { env } from '../config/env.config';

export const userController = {
  getMe: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await userRepository.findById(req.user!.sub);
      sendSuccess(res, user, 'User retrieved');
    } catch (err) { next(err); }
  },

  updateMe: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dto: { name?: string; avatarUrl?: string } = { name: req.body.name };
      if (req.file) dto.avatarUrl = `${env.app.url}/uploads/avatars/${req.file.filename}`;
      const user = await userService.updateMe(req.user!.sub, dto);
      sendSuccess(res, user, 'Profile updated');
    } catch (err) { next(err); }
  },

  changePassword: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await userService.changePassword(req.user!.sub, req.body);
      sendSuccess(res, null, result.message);
    } catch (err) { next(err); }
  },
};
