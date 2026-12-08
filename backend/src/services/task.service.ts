import { taskRepository } from '../repositories/task.repository';
import { labelRepository } from '../repositories/label.repository';
import { projectRepository } from '../repositories/project.repository';
import { activityRepository } from '../repositories/activity.repository';
import { notificationService } from './notification.service';
import { realtime } from './realtime.service';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../middlewares/error.middleware';
import { isUuid } from '../utils/id.utils';
import { dayOf } from '../utils/date.utils';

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

/** The activity log only needs to show that the description changed, not all of it. */
const excerpt = (text: string | null | undefined): string | null =>
  !text ? null : text.length > 120 ? `${text.slice(0, 120)}…` : text;
import { ICreateTaskDto, IUpdateTaskDto, ITaskFilters } from '../interfaces/task.interface';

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
    await activityRepository.create({
      action: 'task.created', projectId,
      userId: creatorId, entityId: task.id, entityType: 'task',
      // The status too: a task created straight into DONE counts as completed then (stats).
      metadata: { title: task.title, status: task.status },
    });

    const newAssignees = (dto.assigneeIds ?? []).filter((id) => id !== creatorId);
    if (newAssignees.length > 0) {
      const actor = await userRepository.findById(creatorId);
      await Promise.all(newAssignees.map((assigneeId) =>
        notificationService.send({
          userId: assigneeId, type: 'task.assigned',
          title: 'Te asignaron una tarea',
          body:  `${actor?.name} te asignó "${task.title}"`,
          projectId, taskId: task.id,
        })
      ));
    }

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

    // Detect which fields actually changed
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
    if (dto.assigneeIds !== undefined) {
      const prevIds = existing.assignees.map((a) => a.userId).sort();
      const nextIds = [...dto.assigneeIds].sort();
      if (prevIds.join(',') !== nextIds.join(',')) {
        changes['assigneeIds'] = { from: prevIds, to: nextIds };
      }
    }

    // Skip logging if only position changed (drag within same column)
    if (Object.keys(changes).length > 0) {
      const action = 'status' in changes ? 'task.status_changed' : 'task.updated';
      await activityRepository.create({
        action, projectId,
        userId, entityId: id, entityType: 'task',
        metadata: { title: existing.title, changes },
      });
    }

    // Notify newly added assignees
    if (dto.assigneeIds !== undefined) {
      const existingIds = new Set(existing.assignees.map((a) => a.userId));
      const added = dto.assigneeIds.filter((aid) => !existingIds.has(aid) && aid !== userId);
      if (added.length > 0) {
        const actor = await userRepository.findById(userId);
        await Promise.all(added.map((assigneeId) =>
          notificationService.send({
            userId: assigneeId, type: 'task.assigned',
            title: 'Te asignaron una tarea',
            body:  `${actor?.name} te asignó "${updated.title}"`,
            projectId, taskId: id,
          })
        ));
      }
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
    await activityRepository.create({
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
    await activityRepository.create({
      action: 'task.restored', projectId,
      userId, entityId: id, entityType: 'task',
      metadata: { title: task.title },
    });
    return task;
  },
};
