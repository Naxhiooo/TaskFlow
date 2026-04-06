import { Router } from 'express';
import { body } from 'express-validator';
import { commentController } from '../controllers/comment.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess } from '../middlewares/project-access.middleware';
import { validateRequest } from '../middlewares/validation.middleware';

const router = Router({ mergeParams: true });

router.use(authenticate);
router.use(requireProjectAccess());

router.get('/',    commentController.getByTask);

router.post(
  '/',
  [body('content').trim().notEmpty().withMessage('Content is required')],
  validateRequest,
  commentController.create,
);

router.put(
  '/:commentId',
  [body('content').trim().notEmpty()],
  validateRequest,
  commentController.update,
);

router.delete('/:commentId', commentController.delete);

export default router;
