import { Router } from 'express';
import { body, query } from 'express-validator';
import { taskController } from '../controllers/task.controller';
import { authenticate } from '../middlewares/auth.middleware';
import {
  requireArchivedTaskAccess, requireArchivedTasksAccess, requireProjectAccess, requireTaskAccess, requireTaskInProject,
  requireTasksAccess,
} from '../middlewares/project-access.middleware';
import { allowOnlyFields, validateRequest } from '../middlewares/validation.middleware';
import { TaskStatus, TaskPriority } from '@prisma/client';

const router = Router({ mergeParams: true });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES: string[] = Object.values(TaskStatus);
const PRIORITIES: string[] = Object.values(TaskPriority);
// Room for any real list of assignees or labels, not for a huge one.
const MAX_IDS = 50;

// Assignees and labels: lists of IDs. The service keeps only the ones that belong to the project.
const idList = (field: string) => [
  body(field).optional().isArray({ max: MAX_IDS }).withMessage(`${field} must be a list of at most ${MAX_IDS} IDs`),
  body(`${field}.*`).isUUID().withMessage(`${field} must contain IDs`),
];

const titleRule = (required: boolean) => (required ? body('title') : body('title').optional())
  .isString().withMessage('Title is required').bail()
  .trim().notEmpty().withMessage('Title is required')
  .isLength({ max: 200 }).withMessage('Title must be 200 characters or fewer');

// null clears the description and the due date. A due date is a calendar day, never a timestamp.
// isString() goes first and bails: the other validators would check the items of an array one by one.
const taskFieldRules = [
  body('description').optional({ values: 'null' })
    .isString().withMessage('Description must be text').bail()
    .isLength({ max: 10000 }).withMessage('Description must be 10000 characters or fewer'),
  body('dueDate').optional({ values: 'null' })
    .isString().withMessage('dueDate must be a date (YYYY-MM-DD) or null').bail()
    .matches(DAY).withMessage('dueDate must be a date (YYYY-MM-DD) or null').bail()
    .isISO8601({ strict: true }).withMessage('dueDate must be a valid date'),
  body('status').optional().isIn(STATUSES).withMessage('Invalid status'),
  body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority'),
  ...idList('assigneeIds'),
  ...idList('labelIds'),
];

// The board's filters arrive as text in the query string; a repeated one arrives as a list. Anything else than
// one known value used to reach the database and fail there with 500.
const isOneOf = (values: string[]) => (value: unknown) => typeof value === 'string' && values.includes(value);
const filterRules = [
  query('status').optional().custom(isOneOf(STATUSES)).withMessage('Invalid status'),
  query('priority').optional().custom(isOneOf(PRIORITIES)).withMessage('Invalid priority'),
  query('assigneeId').optional().custom((value) => typeof value === 'string' && UUID.test(value))
    .withMessage('assigneeId must be an ID'),
  query('search').optional().custom((value) => typeof value === 'string' && value.length <= 200)
    .withMessage('search must be text of 200 characters or fewer'),
];

// Several tasks at once (the list's selection): room for a whole list, in one transaction.
const MAX_BULK = 500;
const BULK_FIELDS = ['status', 'priority', 'assign', 'unassign'];
const bulkIds = [
  body('taskIds').isArray({ min: 1, max: MAX_BULK }).withMessage(`taskIds must be a list of 1 to ${MAX_BULK} task IDs`).bail(),
  body('taskIds.*').isUUID().withMessage('taskIds must contain task IDs'),
];
const bulkChangeRules = [
  ...bulkIds,
  body('status').optional().isIn(STATUSES).withMessage('Invalid status'),
  body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority'),
  body('assign').optional().isUUID().withMessage('assign must be a user ID'),
  body('unassign').optional().isUUID().withMessage('unassign must be a user ID').bail()
    .custom((value, { req }) => value !== req.body.assign).withMessage('assign and unassign must be different people'),
  body().custom((value: Record<string, unknown>) => BULK_FIELDS.some((field) => value[field] !== undefined))
    .withMessage(`Nothing to change: send ${BULK_FIELDS.join(', ')}`),
];

router.use(authenticate);
router.use(requireProjectAccess());

// Before the /:taskId routes. Validated first: the access check reads the list of tasks.
router.patch(
  '/bulk',
  allowOnlyFields('taskIds', ...BULK_FIELDS),
  bulkChangeRules,
  validateRequest,
  requireTasksAccess,
  taskController.bulkUpdate
);
router.delete('/bulk', allowOnlyFields('taskIds'), bulkIds, validateRequest, requireTasksAccess, taskController.bulkDelete);
router.post('/bulk/restore', allowOnlyFields('taskIds'), bulkIds, validateRequest, requireArchivedTasksAccess, taskController.bulkRestore);

// Every /:taskId route checks that the task belongs to :projectId (requireTaskAccess includes that check).
router.get('/', filterRules, validateRequest, taskController.getAll);
router.get('/:taskId', requireTaskInProject, taskController.getById);

router.post(
  '/',
  [titleRule(true), ...taskFieldRules],
  validateRequest,
  taskController.create
);

router.put(
  '/:taskId',
  requireTaskAccess,
  [
    titleRule(false),
    ...taskFieldRules,
    body('position').optional().isInt({ min: 0 }).withMessage('position must be a whole number of 0 or more'),
    body('expectedUpdatedAt').optional().isISO8601().withMessage('expectedUpdatedAt must be a date-time'),
  ],
  validateRequest,
  taskController.update
);

// Deleting archives the task; whoever could delete it can restore it until the purge, 30 days later.
router.delete('/:taskId', requireTaskAccess, taskController.delete);
router.post('/:taskId/restore', requireArchivedTaskAccess, taskController.restore);

export default router;
