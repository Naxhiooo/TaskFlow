import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { logger } from '../utils/logger.utils';

export class AppError extends Error {
  constructor(
    public message: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = 'AppError';
  }
}

interface Failure {
  status: number;
  message: string;
}

// Database errors caused by the request, not by the server.
const PRISMA_ERRORS: Record<string, Failure> = {
  P2025: { status: 404, message: 'El recurso no existe o ya fue eliminado.' },
  P2002: { status: 409, message: 'Ya existe un registro con esos datos.' },
  P2003: { status: 400, message: 'La petición hace referencia a un registro que no existe.' },
  P2000: { status: 400, message: 'Un valor es demasiado largo.' },
  P2023: { status: 400, message: 'Un identificador no es válido.' },
};

/** The answer for an error with a known status: ours, the database's or the body parser's. Null for the rest. */
const knownFailure = (err: unknown): Failure | null => {
  if (err instanceof AppError) return { status: err.statusCode, message: err.message };
  if (err instanceof Prisma.PrismaClientKnownRequestError) return PRISMA_ERRORS[err.code] ?? null;
  if (err instanceof Prisma.PrismaClientValidationError) return { status: 400, message: 'La petición tiene datos no válidos.' };

  // The body parser's errors (http-errors): a body that is not JSON, one over the limit, an unknown encoding…
  const http = err as { type?: unknown; status?: unknown; expose?: unknown };
  if (http.type === 'entity.parse.failed') return { status: 400, message: 'El cuerpo de la petición no es JSON válido.' };
  if (http.type === 'entity.too.large') return { status: 413, message: 'La petición es demasiado grande.' };
  if (http.expose === true && typeof http.status === 'number' && http.status >= 400 && http.status < 500) {
    return { status: http.status, message: 'La petición no es válida.' };
  }
  return null;
};

/** What no route answered gets a JSON 404, like every other answer of the API (Express would send HTML). */
export const notFoundMiddleware = (_req: Request, res: Response): void => {
  res.status(404).json({ success: false, message: 'Ruta no encontrada.' });
};

/**
 * A request's own mistakes answer with their status (404, 409, 400, 413…) and a message for the user; anything
 * else is a failure of the server, answered with 500 and no details. Only those are logged as errors.
 */
export const errorMiddleware = (
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const failure = knownFailure(err);

  if (failure && failure.status < 500) logger.warn(`${req.method} ${req.path} → ${failure.status}: ${err.message}`);
  else logger.error(err.message, { stack: err.stack });

  if (failure) {
    res.status(failure.status).json({ success: false, message: failure.message });
    return;
  }
  res.status(500).json({ success: false, message: 'Internal server error' });
};
