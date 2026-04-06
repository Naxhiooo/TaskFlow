import { Router } from 'express';
import { statsController } from '../controllers/stats.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireProjectAccess } from '../middlewares/project-access.middleware';

const router = Router({ mergeParams: true });

router.use(authenticate);
router.get('/', requireProjectAccess(), statsController.getProjectStats);

export default router;
