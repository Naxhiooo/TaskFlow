import { taskRepository } from '../repositories/task.repository';
import { labelRepository } from '../repositories/label.repository';
import { projectRepository } from '../repositories/project.repository';
import { activityLog } from './activity.service';
import { notificationService } from './notification.service';
import { realtime } from './realtime.service';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../middlewares/error.middleware';
import { isUuid } from '../utils/id.utils';
import { dayOf } from '../utils/date.utils';
import { afterSave } from '../utils/after-save.utils';
import { excerpt } from '../utils/text.utils';

const conflict = () => new AppError('The task was modified by someone else', 409);

/** The version the client edited (the task's updatedAt as it read it), if it sent one. */
const parseVersion = (value: unknown): Date | undefined => {
  if (value === undefined || value === null) return undefined;
  const version = typeof value === 'string' ? new Date(value) : new Date(NaN);
  if (isNaN(version.getTime())) throw new AppError('expectedUpdatedAt must be a date-time', 400);
  return version;
};

/** Blank text means no description. */
const blankToNull = (text: string | null | undefined): string | null => (text && text.trim() ? text : null);
import {
  IBulkTaskChange, IBulkTaskUpdateDto, ICreateTaskDto, IUpdateTaskDto, ITaskFilters,
} from '../interfaces/task.interface';
import { ICreateActivityDto } from '../interfaces/activity.interface';

/** Several tasks at once: each one once, in the order first given. */
const unique = (ids: string[]): string[] => [...new Set(ids)];

/** The list shows it: a task of the selection was deleted, or restored, by someone else meanwhile. */
const someTaskGone = () => new AppError('Alguna de las tareas elegidas ya no está en el proyecto. Recarga la lista y vuelve a intentarlo.', 404);

/** "A", "B", "C" y 2 más: the titles of a notice about several tasks. */
const titlesOf = (tasks: Array<{ title: string }>): string => {
  const quoted = tasks.slice(0, 3).map((task) => `"${excerpt(task.title, 60)}"`);
  const rest = tasks.length - quoted.length;
  if (rest > 0) return `${quoted.join(', ')} y ${rest} más`;
  return quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} y ${quoted[quoted.length - 1]}` : quoted.join('');
};

type Assignee = { userId: string; user: { name: string } };

/** In the task's history: who was assigned to it and who was taken off, by name. */
const logAssignment = (
  projectId: string, userId: string, task: { id: string; title: string }, before: Assignee[], after: Assignee[],
): Promise<void> =>
  afterSave('Assignment entry', async () => {
    const had = new Set(before.map((a) => a.userId));
    const has = new Set(after.map((a) => a.userId));
    const added   = after.filter((a) => !had.has(a.userId)).map((a) => a.user.name);
    const removed = before.filter((a) => !has.has(a.userId)).map((a) => a.user.name);
    if (!added.length && !removed.length) return;
    await activityLog.record({
      action: 'task.assigned', projectId, userId, entityId: task.id, entityType: 'task',
      metadata: { title: task.title, added, removed },
    });
  });

/** Tells the people just assigned to a task, but whoever assigned them, that it is theirs now. */
const notifyAssigned = (projectId: string, actorId: string, task: { id: string; title: string }, userIds: string[]) =>
  afterSave('Assignment notifications', async () => {
    const added = userIds.filter((id) => id !== actorId);
    if (!added.length) return;
    const actor = await userRepository.findById(actorId);
    await Promise.all(added.map((assigneeId) => notificationService.send({
      userId: assigneeId, type: 'task.assigned',
      title: 'Te asignaron una tarea',
      body:  `${actor?.name} te asignó "${task.title}"`,
      projectId, taskId: task.id,
    })));
  });

/** Someone assigned to several tasks at once gets one notice for all of them, not one per task. */
const notifyAssignedToMany = (
  projectId: string, actorId: string, assigneeId: string, tasks: Array<{ id: string; title: string }>,
): Promise<void> => {
  if (tasks.length === 1) return notifyAssigned(projectId, actorId, tasks[0], [assigneeId]);
  return afterSave('Assignment notification', async () => {
    if (!tasks.length || assigneeId === actorId) return;
    const actor = await userRepository.findById(actorId);
    await notificationService.send({
      userId: assigneeId, type: 'task.assigned',
      title: `Te asignaron ${tasks.length} tareas`,
      body:  `${actor?.name} te asignó ${titlesOf(tasks)}`,
      projectId,
    });
  });
};

/** A task can only use labels of its own project. */
const assertLabelsInProject = async (labelIds: unknown, projectId: string): Promise<void> => {
  if (labelIds === undefined || labelIds === null) return;
  if (!Array.isArray(labelIds)) throw new AppError('labelIds must be a list of label IDs', 400);

  const ids = [...new Set(labelIds)];
  if (!ids.length) return;

  const allInProject = ids.every(isUuid)
    && (await labelRepository.countInProject(ids, projectId)) === ids.length;
  // The modal shows this message: a label deleted while the task was open ends up here.
  if (!allInProject) throw new AppError('Alguna etiqueta ya no existe en este proyecto.', 400);
};

/**
 * Only members of the project can be assigned; anyone else in the list is dropped. Dropping rather than
 * rejecting lets a task still be saved when it lists someone who has since left the project.
 */
const memberAssignees = async (assigneeIds: unknown, projectId: string): Promise<string[] | undefined> => {
  if (assigneeIds === undefined || assigneeIds === null) return undefined;
  if (!Array.isArray(assigneeIds)) throw new AppError('assigneeIds must be a list of user IDs', 400);
  return projectRepository.filterMemberIds(projectId, [...new Set(assigneeIds.filter(isUuid))]);
};

export const taskService = {
  getByProject: (projectId: string, filters?: ITaskFilters) =>
    taskRepository.findByProject(projectId, filters),

  /** "My tasks": what is still open and assigned to the user, across their projects. */
  getAssignedTo: (userId: string) =>
    taskRepository.findOpenAssignedTo(userId),

  getById: async (id: string, projectId: string) => {
    const task = await taskRepository.findById(id, projectId);
    if (!task) throw new AppError('Task not found', 404);
    return task;
  },

  create: async (projectId: string, creatorId: string, dto: ICreateTaskDto) => {
    await assertLabelsInProject(dto.labelIds, projectId);
    dto = {
      ...dto,
      ...(dto.description !== undefined && { description: blankToNull(dto.description) }),
      ...(dto.labelIds && { labelIds: [...new Set(dto.labelIds)] }),
      assigneeIds: await memberAssignees(dto.assigneeIds, projectId),
    };
    const task = await taskRepository.create(projectId, creatorId, dto);
    realtime.taskCreated(projectId, task);
    await activityLog.record({
      action: 'task.created', projectId,
      userId: creatorId, entityId: task.id, entityType: 'task',
      // The status too: a task created straight into DONE counts as completed then (stats).
      metadata: { title: task.title, status: task.status },
    });
    await logAssignment(projectId, creatorId, task, [], task.assignees ?? []);
    await notifyAssigned(projectId, creatorId, task, dto.assigneeIds ?? []);

    return task;
  },

  update: async (id: string, userId: string, projectId: string, dto: IUpdateTaskDto) => {
    const existing = await taskService.getById(id, projectId);

    // The client says which version it edited: if the task changed since, its copy is stale and saving it
    // would undo someone else's changes. (The conditional write in the repository closes the gap between
    // this check and the write.)
    const version = parseVersion(dto.expectedUpdatedAt);
    if (version && version.getTime() !== existing.updatedAt.getTime()) throw conflict();

    // The labels are saved with the rest, so the answer is the task as it ends up, labels included.
    await assertLabelsInProject(dto.labelIds, projectId);
    dto = {
      ...dto,
      ...(dto.description !== undefined && { description: blankToNull(dto.description) }),
      ...(dto.labelIds && { labelIds: [...new Set(dto.labelIds)] }),
      assigneeIds: await memberAssignees(dto.assigneeIds, projectId),
    };
    // A move: to the place it was dropped at (an index in the column it goes to), or, when only its status
    // changes, to the end of that column.
    const placeAt = dto.position !== undefined ? dto.position
      : dto.status !== undefined && dto.status !== existing.status ? 'end' as const : undefined;
    const result = await taskRepository.update(id, projectId, dto, version, placeAt);
    if (!result) {
      if (!(await taskRepository.findById(id, projectId))) throw new AppError('Task not found', 404);
      throw conflict();
    }
    const { task: updated, reordered } = result;
    realtime.taskUpdated(projectId, updated);
    realtime.tasksReordered(projectId, reordered.filter((place) => place.id !== id));

    // What changed, for the activity log (who is assigned goes in an entry of its own)
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (dto.status   !== undefined && dto.status   !== existing.status)   changes['status']   = { from: existing.status,   to: dto.status };
    if (dto.priority !== undefined && dto.priority !== existing.priority) changes['priority'] = { from: existing.priority, to: dto.priority };
    if (dto.title    !== undefined && dto.title    !== existing.title)    changes['title']    = { from: existing.title,    to: dto.title };
    if (dto.description !== undefined && dto.description !== (existing.description ?? null)) {
      changes['description'] = { from: excerpt(existing.description), to: excerpt(dto.description) };
    }
    if (dto.dueDate !== undefined) {
      const prevDue = existing.dueDate ? dayOf(existing.dueDate) : null;
      const nextDue = dto.dueDate ?? null;
      if (nextDue !== prevDue) changes['dueDate'] = { from: prevDue, to: nextDue };
    }
    if (dto.labelIds !== undefined) {
      const ids = (labels: Array<{ labelId: string }>) => labels.map((l) => l.labelId).sort().join(',');
      if (ids(existing.labels) !== ids(updated.labels)) {
        changes['labels'] = { from: existing.labels.map((l) => l.label.name), to: updated.labels.map((l) => l.label.name) };
      }
    }

    // A move within its column changes nothing the log shows.
    if (Object.keys(changes).length > 0) {
      const action = 'status' in changes ? 'task.status_changed' : 'task.updated';
      await activityLog.record({
        action, projectId,
        userId, entityId: id, entityType: 'task',
        metadata: { title: existing.title, changes },
      });
    }
    if (dto.assigneeIds !== undefined) {
      await logAssignment(projectId, userId, updated, existing.assignees, updated.assignees);
      const had = new Set(existing.assignees.map((a) => a.userId));
      await notifyAssigned(projectId, userId, updated, dto.assigneeIds.filter((aid) => !had.has(aid)));
    }

    return updated;
  },

  /**
   * Deleting a task archives it: it leaves every board and list, and can be restored (the SPA's "Deshacer") until
   * the daily purge removes it, ARCHIVE_RETENTION_DAYS later.
   */
  delete: async (id: string, userId: string, projectId: string) => {
    const task = await taskService.getById(id, projectId);
    if (!(await taskRepository.archive(id, projectId))) throw new AppError('Task not found', 404);
    realtime.taskDeleted(projectId, id);
    await activityLog.record({
      action: 'task.deleted', projectId,
      userId, entityId: id, entityType: 'task',
      metadata: { title: task.title },
    });
  },

  /** Brings back a deleted (archived) task, as it was; it returns to every open board. */
  restore: async (id: string, userId: string, projectId: string) => {
    if (!(await taskRepository.restore(id, projectId))) throw new AppError('Task not found', 404);
    const task = await taskService.getById(id, projectId);
    realtime.taskCreated(projectId, task);
    await activityLog.record({
      action: 'task.restored', projectId,
      userId, entityId: id, entityType: 'task',
      metadata: { title: task.title },
    });
    return task;
  },

  /**
   * One change to several tasks (the list's selection), to all of them or to none: their status (they go to the end
   * of that column, in the order given), their priority, or a member added to them or taken off. Each task gets the
   * entries a change to it alone would; answers the tasks that changed. Who may change them is checked before
   * (requireTasksAccess).
   */
  bulkUpdate: async (projectId: string, userId: string, dto: IBulkTaskUpdateDto) => {
    const change: IBulkTaskChange = { status: dto.status, priority: dto.priority, assign: dto.assign, unassign: dto.unassign };
    if (change.assign && !(await projectRepository.filterMemberIds(projectId, [change.assign])).length) {
      throw new AppError('Esa persona ya no es miembro del proyecto.', 400);
    }
    const result = await taskRepository.bulkUpdate(unique(dto.taskIds), projectId, change);
    if (!result) throw someTaskGone();
    const { before, tasks, reordered } = result;

    // The tasks that changed go whole; of the others, only those whose place in the column changed.
    const sent = new Set(tasks.map((task) => task.id));
    tasks.forEach((task) => realtime.taskUpdated(projectId, task));
    realtime.tasksReordered(projectId, reordered.filter((place) => !sent.has(place.id)));

    const was = new Map(before.map((task) => [task.id, task]));
    const entries: ICreateActivityDto[] = [];
    for (const task of tasks) {
      const old = was.get(task.id)!;
      const about = { projectId, userId, entityId: task.id, entityType: 'task' as const };
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      if (task.status   !== old.status)   changes['status']   = { from: old.status,   to: task.status };
      if (task.priority !== old.priority) changes['priority'] = { from: old.priority, to: task.priority };
      if (Object.keys(changes).length) {
        entries.push({ ...about, action: 'status' in changes ? 'task.status_changed' : 'task.updated', metadata: { title: old.title, changes } });
      }
      const had = new Set(old.assignees.map((a) => a.userId));
      const has = new Set(task.assignees.map((a) => a.userId));
      const added   = task.assignees.filter((a) => !had.has(a.userId)).map((a) => a.user.name);
      const removed = old.assignees.filter((a) => !has.has(a.userId)).map((a) => a.user.name);
      if (added.length || removed.length) {
        entries.push({ ...about, action: 'task.assigned', metadata: { title: task.title, added, removed } });
      }
    }
    await activityLog.recordMany(entries);

    if (change.assign) {
      const assignee = change.assign;
      await notifyAssignedToMany(projectId, userId, assignee, tasks.filter((task) => !was.get(task.id)!.assignees.some((a) => a.userId === assignee)));
    }
    return tasks;
  },

  /** Deletes (archives) several tasks, all of them or none: `bulkRestore` brings them back until the purge. */
  bulkDelete: async (projectId: string, userId: string, taskIds: string[]): Promise<void> => {
    const tasks = await taskRepository.archiveMany(unique(taskIds), projectId);
    if (!tasks) throw someTaskGone();
    tasks.forEach((task) => realtime.taskDeleted(projectId, task.id));
    await activityLog.recordMany(tasks.map((task) => ({
      action: 'task.deleted' as const, projectId, userId, entityId: task.id, entityType: 'task' as const, metadata: { title: task.title },
    })));
  },

  /** Brings several deleted tasks back, all of them or none (the list's "Deshacer"); they return to every open board. */
  bulkRestore: async (projectId: string, userId: string, taskIds: string[]) => {
    const ids = unique(taskIds);
    if (!(await taskRepository.restoreMany(ids, projectId))) {
      throw new AppError('Alguna de las tareas ya se restauró o ya no existe.', 404);
    }
    const tasks = await taskRepository.findManyByIds(ids, projectId);
    tasks.forEach((task) => realtime.taskCreated(projectId, task));
    await activityLog.recordMany(tasks.map((task) => ({
      action: 'task.restored' as const, projectId, userId, entityId: task.id, entityType: 'task' as const, metadata: { title: task.title },
    })));
    return tasks;
  },
};
