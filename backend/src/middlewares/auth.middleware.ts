import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/jwt.utils';
import { sendError } from '../utils/response.utils';
import { IAuthResponse, IJwtPayload } from '../interfaces/auth.interface';

declare global {
  namespace Express {
    // What passport puts on req.user after a Google or GitHub login.
    interface User extends IAuthResponse {}

    interface Request {
      // Access token payload, set by `authenticate`.
      auth?: IJwtPayload;
    }
  }
}

export const authenticate = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    sendError(res, 'Unauthorized — missing token', 401);
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    req.auth = verifyAccessToken(token);
    next();
  } catch {
    sendError(res, 'Unauthorized — invalid or expired token', 401);
  }
};
