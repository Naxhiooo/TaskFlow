import { createServer } from 'http';
import { Server } from 'socket.io';
import app from './app';
import { env } from './config/env.config';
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
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
});

// ── Socket events ────────────────────────────────────
io.on('connection', (socket) => {
  logger.debug(`Socket connected: ${socket.id}`);

  // Personal room for targeted notifications
  socket.join(`user:${socket.data.user.userId}`);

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
const shutdown = async (): Promise<void> => {
  logger.info('Shutting down...');
  await disconnectPostgres();
  await disconnectMongo();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

bootstrap();
