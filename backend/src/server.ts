import { createServer } from 'http';
import { Server } from 'socket.io';
import app from './app';
import { env, validateEnv } from './config/env.config';
import { connectPostgres, disconnectPostgres } from './config/database.config';
import { connectMongo, disconnectMongo } from './config/mongo.config';
import { logger } from './utils/logger.utils';
import { verifyAccessToken } from './utils/jwt.utils';
import {
  ServerToClientEvents,
  ClientToServerEvents,
  InterServerEvents,
  SocketData,
} from './interfaces/socket.interface';
import { setIo } from './config/io.config';

const httpServer = createServer(app);

export const io = new Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>(httpServer, {
  cors: { origin: env.cors.frontendUrl, credentials: true },
});

setIo(io);

// ── Socket auth ──────────────────────────────────────
io.use((socket, next) => {
  const token = socket.handshake.auth['token'];
  if (!token) return next(new Error('Unauthorized'));

  try {
    const payload = verifyAccessToken(token);
    socket.data.user = { userId: payload.sub, name: payload.email };
    socket.data.tokenExp = payload.exp;
    socket.data.sessionId = payload.sid;
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
});

// ── Socket events ────────────────────────────────────
io.on('connection', (socket) => {
  logger.debug(`Socket connected: ${socket.id}`);

  // The token is only checked at the handshake: close the socket when it expires, so a connection never
  // outlives its session (after a password change, for instance, the old token stops in ≤ 15 min).
  if (socket.data.tokenExp) {
    const msLeft = Math.min(socket.data.tokenExp * 1000 - Date.now(), 2 ** 31 - 1);
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, msLeft));
    socket.on('disconnect', () => clearTimeout(expiry));
  }

  // Personal room for targeted notifications
  socket.join(`user:${socket.data.user.userId}`);
  // The session's room: logging out closes the sockets in it.
  if (socket.data.sessionId) socket.join(`session:${socket.data.sessionId}`);

  socket.on('project:join', (projectId) => {
    socket.join(`project:${projectId}`);
    logger.debug(`${socket.data.user.userId} joined project:${projectId}`);
  });

  socket.on('project:leave', (projectId) => {
    socket.leave(`project:${projectId}`);
  });

  socket.on('disconnect', () => {
    logger.debug(`Socket disconnected: ${socket.id}`);
  });
});

// ── Bootstrap ────────────────────────────────────────
const bootstrap = async (): Promise<void> => {
  // A missing, malformed or example setting stops the API here, with every problem listed, before anything
  // connects.
  const { errors, warnings } = validateEnv();
  warnings.forEach((warning) => logger.warn(`Configuration: ${warning}`));
  if (errors.length) {
    logger.error(`Invalid configuration, the API will not start:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }

  try {
    await connectPostgres();
    logger.info('✅ PostgreSQL connected');

    await connectMongo();
    logger.info('✅ MongoDB connected');

    httpServer.listen(env.port, () => {
      logger.info(`🚀 TaskFlow API running on port ${env.port}`);
    });
  } catch (err) {
    logger.error('Failed to start server', err);
    process.exit(1);
  }
};

// ── Graceful shutdown ────────────────────────────────
const SHUTDOWN_TIMEOUT_MS = 5000;
let shuttingDown = false;

const shutdown = async (exitCode = 0): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down...');

  // If closing hangs, leave anyway.
  setTimeout(() => process.exit(exitCode), SHUTDOWN_TIMEOUT_MS).unref();

  try {
    // Disconnects the sockets and stops the HTTP server from taking new requests.
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await disconnectPostgres();
    await disconnectMongo();
  } catch (err) {
    logger.error('Error during shutdown', { error: err instanceof Error ? err.message : String(err) });
  }
  process.exit(exitCode);
};

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

// ── Last-resort error handlers ───────────────────────
// An error that escaped every handler leaves the process in an unknown state: log it and exit with code
// 1 so that a supervisor (Docker restart policy, systemd, pm2…) starts a clean process.
const onFatalError = (kind: string) => (err: unknown): void => {
  logger.error(kind, {
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  void shutdown(1);
};

process.on('unhandledRejection', onFatalError('Unhandled promise rejection'));
process.on('uncaughtException', onFatalError('Uncaught exception'));

bootstrap();
