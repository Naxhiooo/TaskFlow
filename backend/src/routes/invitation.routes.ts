import { Router } from 'express';
import { body } from 'express-validator';
import { projectController } from '../controllers/project.controller';
import { validateRequest } from '../middlewares/validation.middleware';
import { accountRecoveryRateLimit } from '../middlewares/rate-limit.middleware';

const router = Router();

// Without a session: whoever opens the link of an invitation sent to an address without an account sees which
// project and which address it is for before creating the account. The token is the secret of that link.
router.post(
  '/preview',
  accountRecoveryRateLimit,
  [
    body('token').isString().withMessage('Token is required').bail()
      .trim().notEmpty().withMessage('Token is required')
      .isLength({ max: 200 }).withMessage('Invalid token'),
  ],
  validateRequest,
  projectController.previewInvitation,
);

export default router;
