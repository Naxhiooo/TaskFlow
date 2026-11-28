import { Request, Response, NextFunction } from 'express';
import { commentService } from '../services/comment.service';
import { sendSuccess, sendCreated } from '../utils/response.utils';

export const commentController = {
  getByTask: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const comments = await commentService.getByTask(req.params['taskId'], req.params['projectId']);
      sendSuccess(res, comments, 'Comments retrieved');
    } catch (err) { next(err); }
  },

  create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const comment = await commentService.create(
        req.params['taskId'],
        req.auth!.sub,
        req.body.content,
        req.params['projectId'],
        req.body.mentionIds ?? [],
      );
      sendCreated(res, comment, 'Comment created');
    } catch (err) { next(err); }
  },

  update: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const comment = await commentService.update(
        req.params['commentId'],
        req.auth!.sub,
        req.body.content,
        req.params['taskId'],
        req.params['projectId'],
      );
      sendSuccess(res, comment, 'Comment updated');
    } catch (err) { next(err); }
  },

  delete: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await commentService.delete(req.params['commentId'], req.auth!.sub, req.params['taskId'], req.params['projectId']);
      sendSuccess(res, null, 'Comment deleted');
    } catch (err) { next(err); }
  },
};
