import { Router } from 'express';
import { query } from 'express-validator';
import { taskController } from '../controllers/task.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validateRequest } from '../middlewares/validation.middleware';

const router = Router();

router.use(authenticate);

// The open tasks assigned to whoever asks, across their projects ("Mis tareas" in the dashboard). It only
// takes assignee=me: nobody lists someone else's tasks this way. (custom() sees a repeated parameter as the
// list it is; equals() would check each of its items.)
router.get(
  '/',
  [query('assignee').custom((value) => value === 'me').withMessage('assignee must be "me"')],
  validateRequest,
  taskController.getMine,
);

export default router;
