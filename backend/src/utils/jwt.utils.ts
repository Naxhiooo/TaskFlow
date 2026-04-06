import jwt from 'jsonwebtoken';
import { env } from '../config/env.config';
import { IJwtPayload } from '../interfaces/auth.interface';

export const signAccessToken = (payload: IJwtPayload): string => {
  return jwt.sign(payload, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn,
  } as jwt.SignOptions);
};

export const signRefreshToken = (payload: IJwtPayload): string => {
  return jwt.sign(payload, env.jwt.refreshSecret, {
    expiresIn: env.jwt.refreshExpiresIn,
  } as jwt.SignOptions);
};

export const verifyAccessToken = (token: string): IJwtPayload => {
  return jwt.verify(token, env.jwt.accessSecret) as IJwtPayload;
};

export const verifyRefreshToken = (token: string): IJwtPayload => {
  return jwt.verify(token, env.jwt.refreshSecret) as IJwtPayload;
};
