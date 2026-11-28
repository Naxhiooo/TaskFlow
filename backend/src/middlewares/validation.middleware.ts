import { Request, Response, NextFunction } from 'express';
import { validationResult } from 'express-validator';

// For user and project names, which end up in emails: one line only, so a name cannot add lines of its
// own to a message.
export const NO_CONTROL_CHARS = /^[^\p{Cc}]*$/u;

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

/**
 * Refuses the request unless the body is a plain object whose keys are all in `fields`. Use it where the
 * body maps onto a database row, so that extra keys (relations, IDs, slugs…) are rejected, not ignored.
 */
export const allowOnlyFields = (...fields: string[]) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const body: unknown = req.body;

    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      res.status(422).json({ success: false, message: 'Validation failed', errors: { general: ['The body must be an object'] } });
      return;
    }

    const unknown = Object.keys(body).filter((key) => !fields.includes(key));
    if (unknown.length) {
      res.status(422).json({ success: false, message: 'Validation failed', errors: { general: [`Unknown fields: ${unknown.join(', ')}`] } });
      return;
    }

    next();
  };
