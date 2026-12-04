import { Router, Request, Response, NextFunction } from 'express';
import { body } from 'express-validator';
import passport from '../config/passport.config';
import { authController } from '../controllers/auth.controller';
import { NO_CONTROL_CHARS, validateRequest } from '../middlewares/validation.middleware';
import {
  accountRecoveryRateLimit, authRateLimit, loginIpRateLimit, loginRateLimit, verifyEmailRateLimit,
} from '../middlewares/rate-limit.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { AppError } from '../middlewares/error.middleware';
import { env } from '../config/env.config';
import { sendSuccess } from '../utils/response.utils';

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
    // The invitation that brought them, if any: verifying the address accepts it.
    body('invitationToken').optional().isString().withMessage('Invalid invitation').bail()
      .isLength({ max: 200 }).withMessage('Invalid invitation'),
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
    body('invitationToken').optional().isString().withMessage('Invalid invitation').bail()
      .isLength({ max: 200 }).withMessage('Invalid invitation'),
  ],
  validateRequest,
  authController.verifyEmail,
);

// ── Account recovery ──────────────────────────────────
// They answer the same whether or not the address has an account, and count apart from registering and signing in.
const emailRule = () => body('email')
  .isString().withMessage('Valid email required').bail()
  .trim().toLowerCase().isEmail().withMessage('Valid email required');

router.post('/resend-verification', accountRecoveryRateLimit, [emailRule()], validateRequest, authController.resendVerification);

router.post('/forgot-password', accountRecoveryRateLimit, [emailRule()], validateRequest, authController.forgotPassword);

router.post(
  '/reset-password',
  accountRecoveryRateLimit,
  [
    body('token').isString().withMessage('Token is required').bail()
      .notEmpty().withMessage('Token is required')
      .isLength({ max: 2000 }).withMessage('Invalid token'),
    body('password').isString().withMessage('La contraseña debe tener al menos 8 caracteres.').bail()
      .isLength({ min: 8 }).withMessage('La contraseña debe tener al menos 8 caracteres.'),
  ],
  validateRequest,
  authController.resetPassword,
);

router.get('/me', authenticate, authController.me);

// The OAuth providers this API has credentials for: the sign-in pages only show their buttons.
router.get('/providers', (_req: Request, res: Response) => {
  sendSuccess(res, { google: env.oauth.google.enabled, github: env.oauth.github.enabled }, 'OAuth providers');
});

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

// A provider without credentials has no strategy (see passport.config): send the browser back to the app with a
// message, instead of failing with 500.
export const requireProvider = (provider: 'google' | 'github') =>
  (_req: Request, res: Response, next: NextFunction): void => {
    if (env.oauth[provider].enabled) { next(); return; }
    res.redirect(`${env.cors.frontendUrl}/auth/callback#error=oauth_unavailable`);
  };

// ── Google ────────────────────────────────────────────
router.get('/google',
  requireProvider('google'),
  passport.authenticate('google', { scope: ['profile', 'email'], session: false })
);

router.get('/google/callback',
  requireProvider('google'),
  passport.authenticate('google', { session: false, failureRedirect: `${env.cors.frontendUrl}/auth/login` }),
  oauthCallback,
  oauthError,
);

// ── GitHub ────────────────────────────────────────────
router.get('/github',
  requireProvider('github'),
  passport.authenticate('github', { scope: ['user:email'], session: false })
);

router.get('/github/callback',
  requireProvider('github'),
  passport.authenticate('github', { session: false, failureRedirect: `${env.cors.frontendUrl}/auth/login` }),
  oauthCallback,
  oauthError,
);

export default router;
