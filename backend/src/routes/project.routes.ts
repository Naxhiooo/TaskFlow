import { Router } from 'express';
import { body } from 'express-validator';
import { projectController } from '../controllers/project.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validateRequest } from '../middlewares/validation.middleware';
import { requireProjectAccess } from '../middlewares/project-access.middleware';
import { Role } from '@prisma/client';

const router = Router();

router.use(authenticate);

router.get('/', projectController.getAll);

router.post(
  '/',
  [body('name').trim().notEmpty().withMessage('Project name is required')],
  validateRequest,
  projectController.create
);

router.get('/:projectId', requireProjectAccess(), projectController.getById);

router.put(
  '/:projectId',
  requireProjectAccess(Role.ADMIN),
  [body('name').optional().trim().notEmpty()],
  validateRequest,
  projectController.update
);

router.delete('/:projectId', requireProjectAccess(Role.OWNER), projectController.delete);

router.post(
  '/:projectId/members',
  requireProjectAccess(Role.ADMIN),
  [body('email').trim().toLowerCase().isEmail()],
  validateRequest,
  projectController.inviteMember
);

router.post(
  '/invitations/accept',
  [body('token').notEmpty()],
  validateRequest,
  projectController.acceptInvitation
);

router.post(
  '/invitations/decline',
  [body('token').notEmpty()],
  validateRequest,
  projectController.declineInvitation
);

router.post('/invitations/:invitationId/accept', projectController.acceptInvitationById);
router.post('/invitations/:invitationId/decline', projectController.declineInvitationById);

router.delete(
  '/:projectId/members/:userId',
  requireProjectAccess(Role.ADMIN),
  projectController.removeMember
);

export default router;
