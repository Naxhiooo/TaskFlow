import { Request, Response, NextFunction } from 'express';
import { authService } from '../services/auth.service';
import { sendSuccess, sendCreated } from '../utils/response.utils';

export const authController = {
  register: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, email, password, invitationToken } = req.body;
      const result = await authService.register({ name, email, password, invitationToken });
      sendCreated(res, result, 'User registered successfully');
    } catch (err) { next(err); }
  },

  login: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.login(req.body);
      sendSuccess(res, result, 'Login successful');
    } catch (err) { next(err); }
  },

  refresh: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tokens = await authService.refresh(req.body.refreshToken);
      sendSuccess(res, tokens, 'Tokens refreshed');
    } catch (err) { next(err); }
  },

  logout: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await authService.logout(req.body.refreshToken);
      sendSuccess(res, null, 'Logged out successfully');
    } catch (err) { next(err); }
  },

  verifyEmail: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.verifyEmail(req.body.token, req.body.password, req.body.invitationToken);
      sendSuccess(res, result, 'Email verified successfully');
    } catch (err) { next(err); }
  },

  resendVerification: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.resendVerification(req.body.email);
      sendSuccess(res, null, result.message);
    } catch (err) { next(err); }
  },

  forgotPassword: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.forgotPassword(req.body.email);
      sendSuccess(res, null, result.message);
    } catch (err) { next(err); }
  },

  resetPassword: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.resetPassword(req.body.token, req.body.password);
      sendSuccess(res, null, result.message);
    } catch (err) { next(err); }
  },

  me: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await authService.getMe(req.auth!.sub);
      sendSuccess(res, user, 'Authenticated user');
    } catch (err) { next(err); }
  },
};
