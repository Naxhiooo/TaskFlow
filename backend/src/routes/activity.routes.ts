import { Router } from 'express';
import { activityController } from '../controllers/activity.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess } from '../middlewares/project-access.middleware';

const router = Router({ mergeParams: true });

router.use(authenticate);
router.get('/',       requireProjectAccess(), activityController.getByProject);
router.get('/export', requireProjectAccess(), activityController.exportCsv);

export default router;
