import { Router, Request, Response, NextFunction } from 'express';
import { body } from 'express-validator';
import passport from '../config/passport.config';
import { authController } from '../controllers/auth.controller';
import { validateRequest } from '../middlewares/validation.middleware';
import { authRateLimit } from '../middlewares/rate-limit.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { env } from '../config/env.config';
import { IAuthResponse } from '../interfaces/auth.interface';

const router = Router();

router.post(
  '/register',
  authRateLimit,
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').trim().toLowerCase().isEmail().withMessage('Valid email required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  ],
  validateRequest,
  authController.register
);

router.post(
  '/login',
  authRateLimit,
  [
    body('email').trim().toLowerCase().isEmail(),
    body('password').notEmpty(),
  ],
  validateRequest,
  authController.login
);

router.post(
  '/refresh',
  [body('refreshToken').notEmpty()],
  validateRequest,
  authController.refresh
);

router.post('/logout', authController.logout);

router.post(
  '/verify-email',
  [body('token').notEmpty().withMessage('Token is required')],
  validateRequest,
  authController.verifyEmail,
);

router.get('/me', authenticate, authController.me);

// ── OAuth callback handler ────────────────────────────
const oauthCallback = (req: Request, res: Response) => {
  const { accessToken, refreshToken } = (req.user as IAuthResponse).tokens;
  const url = `${env.cors.frontendUrl}/auth/callback?accessToken=${accessToken}&refreshToken=${refreshToken}`;
  res.redirect(url);
};

const oauthError = (_err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.redirect(`${env.cors.frontendUrl}/auth/callback?error=oauth_failed`);
};

// ── Google ────────────────────────────────────────────
router.get('/google',
  passport.authenticate('google', { scope: ['profile', 'email'], session: false })
);

router.get('/google/callback',
  passport.authenticate('google', { session: false, failureRedirect: `${env.cors.frontendUrl}/auth/login` }),
  oauthCallback,
  oauthError,
);

// ── GitHub ────────────────────────────────────────────
router.get('/github',
  passport.authenticate('github', { scope: ['user:email'], session: false })
);

router.get('/github/callback',
  passport.authenticate('github', { session: false, failureRedirect: `${env.cors.frontendUrl}/auth/login` }),
  oauthCallback,
  oauthError,
);

export default router;
