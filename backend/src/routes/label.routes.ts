import { Router } from 'express';
import { body } from 'express-validator';
import { labelController } from '../controllers/label.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess, requirePermission, requireTaskAccess } from '../middlewares/project-access.middleware';
import { validateRequest } from '../middlewares/validation.middleware';

const router = Router({ mergeParams: true });

router.use(authenticate, requireProjectAccess());

const labelValidation = [
  body('name').isString().withMessage('Name is required').bail()
    .trim().notEmpty().withMessage('Name is required')
    .isLength({ max: 50 }).withMessage('Name must be 50 characters or fewer'),
  body('color').isString().withMessage('Color must be a hex color').bail()
    .trim().matches(/^#[0-9a-fA-F]{6}$/).withMessage('Color must be a hex color'),
];

// Any member creates labels; renaming or deleting one changes every task that carries it (config/permissions.ts).
router.get('/',            labelController.getAll);
router.post('/',           labelValidation, validateRequest, labelController.create);
router.patch('/:labelId',  requirePermission('label.manage'), labelValidation, validateRequest, labelController.update);
router.delete('/:labelId', requirePermission('label.manage'), labelController.delete);

// Task ↔ label assignment (nested under tasks). Changing a task's labels follows the same rule as editing
// the task: it must belong to :projectId, and a MEMBER can only change their own tasks.
router.post('/:labelId/tasks/:taskId',   requireTaskAccess, labelController.addToTask);
router.delete('/:labelId/tasks/:taskId', requireTaskAccess, labelController.removeFromTask);

export default router;
