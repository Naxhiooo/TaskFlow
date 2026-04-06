import { taskRepository } from '../repositories/task.repository';
import { activityRepository } from '../repositories/activity.repository';
import { notificationService } from './notification.service';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../middlewares/error.middleware';
import { ICreateTaskDto, IUpdateTaskDto, ITaskFilters } from '../interfaces/task.interface';

export const taskService = {
  getByProject: (projectId: string, filters?: ITaskFilters) =>
    taskRepository.findByProject(projectId, filters),

  getById: async (id: string) => {
    const task = await taskRepository.findById(id);
    if (!task) throw new AppError('Task not found', 404);
    return task;
  },

  create: async (projectId: string, creatorId: string, dto: ICreateTaskDto) => {
    const task = await taskRepository.create(projectId, creatorId, dto);
    await activityRepository.create({
      action: 'task.created', projectId,
      userId: creatorId, entityId: task.id, entityType: 'task',
      metadata: { title: task.title },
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
    const existing = await taskService.getById(id);
    const updated  = await taskRepository.update(id, dto);

    // Detect which fields actually changed
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (dto.status   !== undefined && dto.status   !== existing.status)   changes['status']   = { from: existing.status,   to: dto.status };
    if (dto.priority !== undefined && dto.priority !== existing.priority) changes['priority'] = { from: existing.priority, to: dto.priority };
    if (dto.title    !== undefined && dto.title    !== existing.title)    changes['title']    = { from: existing.title,    to: dto.title };
    if (dto.dueDate !== undefined) {
      const prevDue = existing.dueDate ? new Date(existing.dueDate).toISOString().split('T')[0] : null;
      if (dto.dueDate !== prevDue) changes['dueDate'] = { from: prevDue, to: dto.dueDate };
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

  delete: async (id: string, userId: string, projectId: string) => {
    const task = await taskService.getById(id);
    await taskRepository.delete(id);
    await activityRepository.create({
      action: 'task.deleted', projectId,
      userId, entityId: id, entityType: 'task',
      metadata: { title: task.title },
    });
  },
};
