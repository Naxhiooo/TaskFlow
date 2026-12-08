import { ITask } from './task.interface';
import { IComment } from './comment.interface';
import { INotification } from './notification.interface';

export interface ISocketUser {
  userId: string;
  name: string;
}

export interface ServerToClientEvents {
  'task:created': (task: ITask) => void;
  'task:updated': (task: Partial<ITask> & { id: string }) => void;
  'task:deleted': (taskId: string) => void;
  /** After a move: the new position of each task that shifted in that column. */
  'task:positions': (positions: Array<{ id: string; position: number }>) => void;
  'comment:created': (comment: IComment) => void;
  'member:joined': (data: { userId: string; name: string }) => void;
  'member:left': (data: { userId: string }) => void;
  'notification': (notification: INotification) => void;
  error: (message: string) => void;
}

export interface ClientToServerEvents {
  'project:join': (projectId: string) => void;
  'project:leave': (projectId: string) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  user: ISocketUser;
  /** `exp` of the access token used at the handshake (seconds since the epoch). */
  tokenExp?: number;
  /** The session of that token (`sid`), so logging out can close this connection. */
  sessionId?: string;
}
