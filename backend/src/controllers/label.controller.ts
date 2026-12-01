import { Request, Response, NextFunction } from 'express';
import { labelRepository } from '../repositories/label.repository';
import { taskRepository } from '../repositories/task.repository';
import { realtime } from '../services/realtime.service';
import { AppError } from '../middlewares/error.middleware';
import { sendSuccess, sendCreated } from '../utils/response.utils';
import { isUuid } from '../utils/id.utils';

/** A label from another project is treated as missing. */
const findLabelInProject = async (labelId: string, projectId: string) => {
  const label = isUuid(labelId) ? await labelRepository.findById(labelId, projectId) : null;
  if (!label) throw new AppError('Label not found', 404);
  return label;
};

/** Labels can only go on tasks of their own project, the one in the URL. */
const assertTaskAndLabelInProject = async (taskId: string, labelId: string, projectId: string) => {
  const task = await taskRepository.findById(taskId, projectId);
  if (!task) throw new AppError('Task not found', 404);
  await findLabelInProject(labelId, projectId);
};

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
      const { projectId, labelId } = req.params;
      const { name, color } = req.body;
      await findLabelInProject(labelId, projectId);
      const label = await labelRepository.update(labelId, projectId, name, color);
      // The cards that carry it show its new name and color.
      await realtime.tasksChanged(projectId, await labelRepository.taskIdsWith(labelId));
      sendSuccess(res, label, 'Label updated');
    } catch (err) { next(err); }
  },

  delete: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { projectId, labelId } = req.params;
      await findLabelInProject(labelId, projectId);
      // Read before deleting it, which takes it off its tasks.
      const taskIds = await labelRepository.taskIdsWith(labelId);
      await labelRepository.delete(labelId, projectId);
      await realtime.tasksChanged(projectId, taskIds);
      sendSuccess(res, null, 'Label deleted');
    } catch (err) { next(err); }
  },

  addToTask: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { projectId, taskId, labelId } = req.params;
      await assertTaskAndLabelInProject(taskId, labelId, projectId);
      await labelRepository.addToTask(taskId, labelId);
      await realtime.tasksChanged(projectId, [taskId]);
      sendSuccess(res, null, 'Label added');
    } catch (err) { next(err); }
  },

  removeFromTask: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { projectId, taskId, labelId } = req.params;
      if (!isUuid(labelId)) throw new AppError('Label not found', 404);
      const task = await taskRepository.findById(taskId, projectId);
      if (!task) throw new AppError('Task not found', 404);
      // Only the task has to be in this project. The link is removed whatever project the label belongs
      // to, so a label attached before labels were scoped can still be taken off, and removing a link
      // that is already gone (e.g. the label was just deleted) is not an error.
      await labelRepository.removeFromTask(taskId, labelId, projectId);
      await realtime.tasksChanged(projectId, [taskId]);
      sendSuccess(res, null, 'Label removed');
    } catch (err) { next(err); }
  },
};
