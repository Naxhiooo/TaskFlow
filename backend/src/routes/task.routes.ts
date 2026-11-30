import { Router } from 'express';
import { body } from 'express-validator';
import { taskController } from '../controllers/task.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess, requireTaskAccess, requireTaskInProject } from '../middlewares/project-access.middleware';
import { validateRequest } from '../middlewares/validation.middleware';
import { TaskStatus, TaskPriority } from '@prisma/client';

const router = Router({ mergeParams: true });

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// null clears the description and the due date. A due date is a calendar day, never a timestamp.
// isString() goes first and bails: the other validators would check the items of an array one by one.
const taskFieldRules = [
  body('description').optional({ values: 'null' }).isString().withMessage('Description must be text'),
  body('dueDate').optional({ values: 'null' })
    .isString().withMessage('dueDate must be a date (YYYY-MM-DD) or null').bail()
    .matches(DAY).withMessage('dueDate must be a date (YYYY-MM-DD) or null').bail()
    .isISO8601({ strict: true }).withMessage('dueDate must be a valid date'),
  body('status').optional().isIn(Object.values(TaskStatus)).withMessage('Invalid status'),
  body('priority').optional().isIn(Object.values(TaskPriority)).withMessage('Invalid priority'),
];

router.use(authenticate);
router.use(requireProjectAccess());

// Every /:taskId route checks that the task belongs to :projectId (requireTaskAccess includes that check).
router.get('/', taskController.getAll);
router.get('/:taskId', requireTaskInProject, taskController.getById);

router.post(
  '/',
  [body('title').trim().notEmpty().withMessage('Title is required'), ...taskFieldRules],
  validateRequest,
  taskController.create
);

router.put(
  '/:taskId',
  requireTaskAccess,
  [
    body('title').optional().trim().notEmpty(),
    ...taskFieldRules,
    body('expectedUpdatedAt').optional().isISO8601().withMessage('expectedUpdatedAt must be a date-time'),
  ],
  validateRequest,
  taskController.update
);

router.delete('/:taskId', requireTaskAccess, taskController.delete);

export default router;
