import { Request, Response, NextFunction } from 'express';
import { labelRepository } from '../repositories/label.repository';
import { taskRepository } from '../repositories/task.repository';
import { AppError } from '../middlewares/error.middleware';
import { sendSuccess, sendCreated } from '../utils/response.utils';

export const labelController = {
  getAll: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const labels = await labelRepository.findByProject(req.params['projectId']);
      sendSuccess(res, labels);
    } catch (err) { next(err); }
  },

  create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, color } = req.body;
      const label = await labelRepository.create(req.params['projectId'], name, color);
      sendCreated(res, label, 'Label created');
    } catch (err) { next(err); }
  },

  update: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, color } = req.body;
      const label = await labelRepository.update(req.params['labelId'], name, color);
      sendSuccess(res, label, 'Label updated');
    } catch (err) { next(err); }
  },

  delete: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await labelRepository.delete(req.params['labelId']);
      sendSuccess(res, null, 'Label deleted');
    } catch (err) { next(err); }
  },

  addToTask: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { taskId, labelId } = req.params;
      const task = await taskRepository.findById(taskId);
      if (!task) throw new AppError('Task not found', 404);
      await labelRepository.addToTask(taskId, labelId);
      sendSuccess(res, null, 'Label added');
    } catch (err) { next(err); }
  },

  removeFromTask: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { taskId, labelId } = req.params;
      await labelRepository.removeFromTask(taskId, labelId);
      sendSuccess(res, null, 'Label removed');
    } catch (err) { next(err); }
  },
};
