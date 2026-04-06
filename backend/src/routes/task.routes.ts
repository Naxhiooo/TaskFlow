import { Router } from 'express';
import { body } from 'express-validator';
import { taskController } from '../controllers/task.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess, requireTaskAccess } from '../middlewares/project-access.middleware';
import { validateRequest } from '../middlewares/validation.middleware';

const router = Router({ mergeParams: true });

router.use(authenticate);
router.use(requireProjectAccess());

router.get('/', taskController.getAll);
router.get('/:taskId', taskController.getById);

router.post(
  '/',
  [body('title').trim().notEmpty().withMessage('Title is required')],
  validateRequest,
  taskController.create
);

router.put(
  '/:taskId',
  requireTaskAccess,
  [body('title').optional().trim().notEmpty()],
  validateRequest,
  taskController.update
);

router.delete('/:taskId', requireTaskAccess, taskController.delete);

export default router;
