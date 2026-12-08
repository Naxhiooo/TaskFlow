import { getIo } from '../config/io.config';
import { taskRepository } from '../repositories/task.repository';
import { logger } from '../utils/logger.utils';
import { ITask } from '../interfaces/task.interface';

const room = (projectId: string) => `project:${projectId}`;

/**
 * Changes to a project's tasks, sent to the project's room so every open board applies them at once. Only
 * members can join that room (config/socket.handlers.ts), and leaving the project takes their connections
 * out of it. Whoever made the change gets the event too: the board keeps the newest version of each task,
 * whichever arrives first, the event or the answer to the request.
 */
export const realtime = {
  taskCreated: (projectId: string, task: ITask): void => {
    getIo()?.to(room(projectId)).emit('task:created', task);
  },

  taskUpdated: (projectId: string, task: ITask): void => {
    getIo()?.to(room(projectId)).emit('task:updated', task);
  },

  taskDeleted: (projectId: string, taskId: string): void => {
    getIo()?.to(room(projectId)).emit('task:deleted', taskId);
  },

  /** A task moved into a column: the new position of each other task there that shifted. */
  tasksReordered: (projectId: string, positions: Array<{ id: string; position: number }>): void => {
    if (positions.length) getIo()?.to(room(projectId)).emit('task:positions', positions);
  },

  /**
   * After a change that does not go through the task's own update (its labels, its comments, a member who
   * left): reads those tasks again and sends them. A failure is only logged, since the change is saved.
   */
  tasksChanged: async (projectId: string, taskIds: string[] | undefined): Promise<void> => {
    if (!getIo() || !taskIds?.length) return;
    try {
      const tasks = await taskRepository.findManyByIds(taskIds, projectId);
      tasks.forEach((task) => realtime.taskUpdated(projectId, task));
    } catch (err) {
      logger.error('Could not send the changed tasks', { error: err instanceof Error ? err.message : String(err) });
    }
  },

  /** A deleted (archived) project: nobody gets its changes any more. */
  closeProject: (projectId: string): void => {
    getIo()?.in(room(projectId)).socketsLeave(room(projectId));
  },

  /** The user is no longer a member: their open connections stop getting the project's changes. */
  removeFromProject: (projectId: string, userId: string): void => {
    getIo()?.in(`user:${userId}`).socketsLeave(room(projectId));
  },

  /** A deleted account: its open connections close, and with them every room they were in. */
  disconnectUser: (userId: string): void => {
    getIo()?.in(`user:${userId}`).disconnectSockets(true);
  },
};
