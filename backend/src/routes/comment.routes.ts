import { Router } from 'express';
import { body } from 'express-validator';
import { commentController } from '../controllers/comment.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess, requireTaskInProject } from '../middlewares/project-access.middleware';
import { validateRequest } from '../middlewares/validation.middleware';

const router = Router({ mergeParams: true });

const contentRule = () => body('content')
  .isString().withMessage('Content is required').bail()
  .trim().notEmpty().withMessage('Content is required')
  .isLength({ max: 5000 }).withMessage('Content must be 5000 characters or fewer');

// Who the comment mentions: IDs of project members (the service ignores anyone else).
const mentionRules = [
  body('mentionIds').optional().isArray({ max: 50 }).withMessage('mentionIds must be a list of at most 50 IDs'),
  body('mentionIds.*').isUUID().withMessage('mentionIds must contain IDs'),
];

router.use(authenticate);
router.use(requireProjectAccess());
// requireProjectAccess only proves membership of :projectId: the task in the URL must belong to it too.
router.use(requireTaskInProject);

router.get('/',    commentController.getByTask);

router.post(
  '/',
  [contentRule(), ...mentionRules],
  validateRequest,
  commentController.create,
);

router.put(
  '/:commentId',
  [contentRule()],
  validateRequest,
  commentController.update,
);

router.delete('/:commentId', commentController.delete);

export default router;
