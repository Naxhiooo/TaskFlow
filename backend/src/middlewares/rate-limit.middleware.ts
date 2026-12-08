import { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.config';
import { verifyAccessToken } from '../utils/jwt.utils';

const { windowMs, max, authMax, loginIpMax } = env.rateLimit;

/**
 * The counter a request uses: a signed-in user's requests count against that user wherever they come from
 * (an office behind one IP is not one user), the rest against the IP. The token is verified, so a forged
 * one cannot pick a fresh counter.
 */
export const rateLimitKey = (req: Request): string => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      return `user:${verifyAccessToken(header.slice(7)).sub}`;
    } catch { /* expired or not ours: counted by IP */ }
  }
  return `ip:${req.ip}`;
};

// The OAuth hops are page navigations, not API calls: they get the app back, not a JSON body.
const OAUTH_NAVIGATION = /^\/api\/v1\/auth\/(google|github)(\/callback)?\/?$/;

export const isOAuthNavigation = (path: string): boolean => OAUTH_NAVIGATION.test(path);

const tooManyRequests = (message: string) => (req: Request, res: Response): void => {
  if (isOAuthNavigation(req.path)) {
    res.redirect(`${env.cors.frontendUrl}/auth/callback#error=rate_limited`);
    return;
  }
  res.status(429).json({ success: false, message });
};

export const globalRateLimit = rateLimit({
  windowMs,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  // The health check and the avatars are not API calls.
  skip: (req) => req.path === '/api/v1/health' || req.path.startsWith('/uploads/'),
  handler: tooManyRequests('Demasiadas solicitudes seguidas. Espera unos minutos e inténtalo de nuevo.'),
});

export const authRateLimit = rateLimit({
  windowMs,
  limit: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' },
});

// Resending the verification link, asking for a password reset link and using it: a counter of their own per IP,
// so these forms do not use up the attempts to register and sign in, nor the other way round.
export const accountRecoveryRateLimit = rateLimit({
  windowMs,
  limit: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' },
});

// Failed sign-ins per IP across every address, with room for the typos of people sharing one: bounds
// trying many accounts from one address (credential stuffing). Signing in successfully does not count.
export const loginIpRateLimit = rateLimit({
  windowMs,
  limit: loginIpMax,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, message: 'Demasiados intentos de inicio de sesión desde esta red. Espera unos minutos e inténtalo de nuevo.' },
});

// Failed sign-ins per address and IP: guessing one account's password stays limited, while the people
// sharing an IP can still sign in, and signing in successfully does not count.
export const loginRateLimit = rateLimit({
  windowMs,
  limit: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email ?? '').trim().toLowerCase()}`,
  message: { success: false, message: 'Demasiados intentos de inicio de sesión. Espera unos minutos e inténtalo de nuevo.' },
});

// Activating an account checks a password: its own counter, so it does not use up the login attempts.
export const verifyEmailRateLimit = rateLimit({
  windowMs,
  limit: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Demasiados intentos de verificación. Espera unos minutos e inténtalo de nuevo.' },
});

// Per user, and separate from the login attempts.
export const passwordRateLimit = rateLimit({
  windowMs,
  limit: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  message: { success: false, message: 'Demasiados intentos de cambio de contraseña. Espera unos minutos e inténtalo de nuevo.' },
});

// Deleting the account also checks the password: per user, with a counter of its own.
export const accountDeletionRateLimit = rateLimit({
  windowMs,
  limit: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  message: { success: false, message: 'Demasiados intentos de eliminar la cuenta. Espera unos minutos e inténtalo de nuevo.' },
});
