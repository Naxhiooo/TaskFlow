import { Router } from 'express';
import { query } from 'express-validator';
import { activityController } from '../controllers/activity.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess } from '../middlewares/project-access.middleware';
import { validateRequest } from '../middlewares/validation.middleware';
import { isUuid } from '../utils/id.utils';

const router = Router({ mergeParams: true });

// Only the entries about one thing in the project (a task's history). A repeated parameter arrives as a list.
const filterRules = [
  query('entityId').optional().custom((value) => typeof value === 'string' && isUuid(value))
    .withMessage('entityId must be an ID'),
];

router.use(authenticate);
router.get('/',       requireProjectAccess(), filterRules, validateRequest, activityController.getByProject);
router.get('/export', requireProjectAccess(), activityController.exportCsv);

export default router;
