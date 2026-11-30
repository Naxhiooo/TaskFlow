import { Router, Request, Response, NextFunction } from 'express';
import { body } from 'express-validator';
import passport from '../config/passport.config';
import { authController } from '../controllers/auth.controller';
import { NO_CONTROL_CHARS, validateRequest } from '../middlewares/validation.middleware';
import { authRateLimit, loginIpRateLimit, loginRateLimit, verifyEmailRateLimit } from '../middlewares/rate-limit.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { AppError } from '../middlewares/error.middleware';
import { env } from '../config/env.config';

const router = Router();

router.post(
  '/register',
  authRateLimit,
  [
    body('name').trim().notEmpty().withMessage('Name is required')
      .isLength({ max: 100 }).withMessage('Name must be 100 characters or fewer')
      .matches(NO_CONTROL_CHARS).withMessage('Name cannot contain line breaks'),
    body('email').trim().toLowerCase().isEmail().withMessage('Valid email required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  ],
  validateRequest,
  authController.register
);

router.post(
  '/login',
  loginIpRateLimit,
  loginRateLimit,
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

router.post(
  '/logout',
  [body('refreshToken').isString().notEmpty()],
  validateRequest,
  authController.logout
);

// Verifying needs the password chosen at registration as well as the link (see authService.verifyEmail).
router.post(
  '/verify-email',
  verifyEmailRateLimit,
  [
    body('token').isString().notEmpty().withMessage('Token is required'),
    body('password').isString().notEmpty().withMessage('Password is required'),
  ],
  validateRequest,
  authController.verifyEmail,
);

router.get('/me', authenticate, authController.me);

// ── OAuth callback handler ────────────────────────────
// The tokens go in the URL fragment, not the query string: browsers never send the fragment to a
// server, so the tokens stay out of server logs and Referer headers. The SPA removes it from the
// address bar and from history as soon as it reads it, and swaps the refresh token for a new one.
export const oauthCallback = (req: Request, res: Response) => {
  const { accessToken, refreshToken } = req.user!.tokens;
  const fragment = new URLSearchParams({ accessToken, refreshToken }).toString();
  res.redirect(`${env.cors.frontendUrl}/auth/callback#${fragment}`);
};

export const oauthError = (err: Error, _req: Request, res: Response, _next: NextFunction) => {
  const reason = err instanceof AppError && err.statusCode === 403 ? 'unverified_email' : 'oauth_failed';
  res.redirect(`${env.cors.frontendUrl}/auth/callback#error=${reason}`);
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
