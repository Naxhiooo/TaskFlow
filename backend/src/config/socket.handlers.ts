import type { Server, Socket } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt.utils';
import { logger } from '../utils/logger.utils';
import { isUuid } from '../utils/id.utils';
import { projectRepository } from '../repositories/project.repository';
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  InterServerEvents,
  SocketData,
} from '../interfaces/socket.interface';

type IoServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
export type IoSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

/** The handshake carries the access token: without a valid one there is no connection. */
export const authenticateSocket = (socket: IoSocket, next: (err?: Error) => void): void => {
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
};

/**
 * A project's room carries the changes to its tasks (services/realtime.service.ts), so only the project's
 * members can join it: anyone else asking is ignored. Membership is checked asynchronously, so a room the
 * client left before the answer arrived is not joined after all.
 */
export const handleProjectRooms = (socket: IoSocket): void => {
  const wanted = new Set<string>();

  socket.on('project:join', async (projectId) => {
    if (!isUuid(projectId)) return;
    wanted.add(projectId);
    try {
      const member = await projectRepository.findMember(projectId, socket.data.user.userId);
      if (!member) {
        wanted.delete(projectId);
        logger.debug(`${socket.data.user.userId} is not a member of project:${projectId}: not joined`);
        return;
      }
      if (!wanted.has(projectId) || socket.disconnected) return;
      await socket.join(`project:${projectId}`);
      logger.debug(`${socket.data.user.userId} joined project:${projectId}`);
    } catch (err) {
      logger.error('Could not check the membership for a project room', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  socket.on('project:leave', async (projectId) => {
    if (typeof projectId !== 'string') return;
    wanted.delete(projectId);
    await socket.leave(`project:${projectId}`);
  });
};

export const registerSocketHandlers = (io: IoServer): void => {
  io.use(authenticateSocket);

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

    handleProjectRooms(socket);

    socket.on('disconnect', () => {
      logger.debug(`Socket disconnected: ${socket.id}`);
    });
  });
};
