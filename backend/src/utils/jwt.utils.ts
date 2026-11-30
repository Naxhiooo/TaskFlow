import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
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
