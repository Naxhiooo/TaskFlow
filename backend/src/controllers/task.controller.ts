import { Request, Response, NextFunction } from 'express';
import { taskService } from '../services/task.service';
import { sendSuccess, sendCreated } from '../utils/response.utils';
import { ITaskFilters } from '../interfaces/task.interface';
import { TaskStatus, TaskPriority } from '@prisma/client';

export const taskController = {
  getAll: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters: ITaskFilters = {
        status:     req.query['status'] as TaskStatus | undefined,
        priority:   req.query['priority'] as TaskPriority | undefined,
        assigneeId: req.query['assigneeId'] as string | undefined,
        search:     req.query['search'] as string | undefined,
      };
      const tasks = await taskService.getByProject(req.params['projectId'], filters);
      sendSuccess(res, tasks, 'Tasks retrieved');
    } catch (err) { next(err); }
  },

  getMine: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tasks = await taskService.getAssignedTo(req.auth!.sub);
      sendSuccess(res, tasks, 'Tasks retrieved');
    } catch (err) { next(err); }
  },

  getById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const task = await taskService.getById(req.params['taskId'], req.params['projectId']);
      sendSuccess(res, task, 'Task retrieved');
    } catch (err) { next(err); }
  },

  create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const task = await taskService.create(req.params['projectId'], req.auth!.sub, req.body);
      sendCreated(res, task, 'Task created');
    } catch (err) { next(err); }
  },

  update: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const task = await taskService.update(
        req.params['taskId'], req.auth!.sub, req.params['projectId'], req.body
      );
      sendSuccess(res, task, 'Task updated');
    } catch (err) { next(err); }
  },

  delete: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await taskService.delete(req.params['taskId'], req.auth!.sub, req.params['projectId']);
      sendSuccess(res, null, 'Task deleted');
    } catch (err) { next(err); }
  },

  restore: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const task = await taskService.restore(req.params['taskId'], req.auth!.sub, req.params['projectId']);
      sendSuccess(res, task, 'Task restored');
    } catch (err) { next(err); }
  },
};
