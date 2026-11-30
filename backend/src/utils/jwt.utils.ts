import jwt from 'jsonwebtoken';
import { createHmac, randomUUID } from 'crypto';
import { env } from '../config/env.config';
import { IJwtPayload } from '../interfaces/auth.interface';

// Every token gets its own ID (jti). Without it, two sign-ins of the same user within the same second
// produce identical tokens, and storing the second refresh token fails on its unique constraint.

export const signAccessToken = (payload: IJwtPayload): string => {
  return jwt.sign(payload, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn,
    jwtid: randomUUID(),
  } as jwt.SignOptions);
};

export const signRefreshToken = (payload: IJwtPayload): string => {
  return jwt.sign(payload, env.jwt.refreshSecret, {
    expiresIn: env.jwt.refreshExpiresIn,
    jwtid: randomUUID(),
  } as jwt.SignOptions);
};

export const verifyAccessToken = (token: string): IJwtPayload => {
  return jwt.verify(token, env.jwt.accessSecret) as IJwtPayload;
};

export const verifyRefreshToken = (token: string): IJwtPayload => {
  return jwt.verify(token, env.jwt.refreshSecret) as IJwtPayload;
};

/** The session a token belongs to, read without checking the token: only for tokens known to be ours. */
export const sessionIdOf = (token: string): string | undefined => {
  const payload = jwt.decode(token);
  return payload && typeof payload === 'object' && typeof payload['sid'] === 'string' ? payload['sid'] : undefined;
};

// ── Password reset links ──────────────────────────────
// Signed with a key of their own, derived from the refresh secret: a reset link is never accepted as an access or
// refresh token, nor the other way round.
const resetKey = (): string =>
  createHmac('sha256', env.jwt.refreshSecret).update('taskflow:password-reset').digest('hex');

// Ties a link to the password it replaces: once another password is saved (with this link or any other way), the
// link stops matching, so it works only once. Keyed, so the link reveals nothing about the password hash.
const passwordFingerprint = (passwordHash: string | null): string =>
  createHmac('sha256', resetKey()).update(passwordHash ?? '').digest('base64url');

const PASSWORD_RESET = 'password-reset';

/** A link to choose a new password: valid for an hour, and until the account's password changes. */
export const signPasswordResetToken = (userId: string, passwordHash: string | null): string =>
  jwt.sign({ purpose: PASSWORD_RESET, pwd: passwordFingerprint(passwordHash) }, resetKey(), {
    subject: userId,
    expiresIn: '1h',
    jwtid: randomUUID(),
  });

/** Who a password reset link is for; null when it is not one of ours, has expired or is another kind of token. */
export const readPasswordResetToken = (token: string): { userId: string; fingerprint: string } | null => {
  try {
    const payload = jwt.verify(token, resetKey(), { algorithms: ['HS256'] });
    if (typeof payload !== 'object' || payload['purpose'] !== PASSWORD_RESET) return null;
    if (typeof payload.sub !== 'string' || typeof payload['pwd'] !== 'string') return null;
    return { userId: payload.sub, fingerprint: payload['pwd'] };
  } catch {
    return null;
  }
};

/** Whether the account still has the password the link was issued for. */
export const passwordResetMatches = (fingerprint: string, passwordHash: string | null): boolean =>
  fingerprint === passwordFingerprint(passwordHash);
