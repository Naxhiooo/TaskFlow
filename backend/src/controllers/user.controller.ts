import { Request, Response, NextFunction } from 'express';
import { userService } from '../services/user.service';
import { AVATAR_URL_PATH, saveAvatar } from '../config/upload.config';
import { sendSuccess } from '../utils/response.utils';

export const userController = {
  getMe: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await userService.getMe(req.auth!.sub);
      sendSuccess(res, user, 'User retrieved');
    } catch (err) { next(err); }
  },

  updateMe: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dto: { name?: string; avatarUrl?: string } = { name: req.body.name };
      // Stored relative to the site, so it keeps working on any domain.
      if (req.file) dto.avatarUrl = AVATAR_URL_PATH + await saveAvatar(req.file);
      const user = await userService.updateMe(req.auth!.sub, dto);
      sendSuccess(res, user, 'Profile updated');
    } catch (err) { next(err); }
  },

  changePassword: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await userService.changePassword(req.auth!.sub, req.body);
      sendSuccess(res, null, result.message);
    } catch (err) { next(err); }
  },
};
