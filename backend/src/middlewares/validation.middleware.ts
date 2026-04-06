import { Request, Response, NextFunction } from 'express';
import { validationResult } from 'express-validator';

export const validateRequest = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    const grouped = errors.array().reduce<Record<string, string[]>>((acc, err) => {
      const field = 'path' in err ? String(err.path) : 'general';
      acc[field] = acc[field] ?? [];
      acc[field].push(err.msg);
      return acc;
    }, {});

    res.status(422).json({ success: false, message: 'Validation failed', errors: grouped });
    return;
  }

  next();
};
