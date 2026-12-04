import { createServer } from 'http';
import { Server } from 'socket.io';
import app from './app';
import { env, validateEnv } from './config/env.config';
import { connectPostgres, disconnectPostgres } from './config/database.config';
import { connectMongo, disconnectMongo } from './config/mongo.config';
import { logger } from './utils/logger.utils';
import {
  ServerToClientEvents,
  ClientToServerEvents,
  InterServerEvents,
  SocketData,
} from './interfaces/socket.interface';
import { setIo } from './config/io.config';
import { registerSocketHandlers } from './config/socket.handlers';
import { startScheduler } from './jobs/scheduler';
import { purgeArchivedJob } from './jobs/purge-archived.job';
import { dueRemindersJob } from './jobs/due-reminders.job';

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
// The handshake's authentication and the rooms (config/socket.handlers.ts).
registerSocketHandlers(io);

// The daily jobs (jobs/scheduler.ts), once the databases are connected; stopped on shutdown.
let stopJobs: (() => void) | null = null;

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

    if (env.jobs.enabled) stopJobs = startScheduler([purgeArchivedJob, dueRemindersJob]);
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

  stopJobs?.();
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
