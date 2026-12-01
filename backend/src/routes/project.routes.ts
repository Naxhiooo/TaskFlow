import { Router } from 'express';
import { body } from 'express-validator';
import { projectController } from '../controllers/project.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { allowOnlyFields, NO_CONTROL_CHARS, validateRequest } from '../middlewares/validation.middleware';
import { requireProjectAccess } from '../middlewares/project-access.middleware';
import { Role } from '@prisma/client';

const router = Router();

// The token of an invitation link: text, never an object, and short.
const invitationToken = () => body('token')
  .isString().withMessage('Token is required').bail()
  .trim().notEmpty().withMessage('Token is required')
  .isLength({ max: 200 }).withMessage('Invalid token');

// Only `name` and `description` can be set from the request. Any other field is refused, so relation
// fields (members, tasks, labels, invitations…) and columns such as id or slug never get near Prisma,
// which would apply them as nested writes. The controller and the repository also copy both fields
// explicitly.
const projectFields = (mode: 'create' | 'update') => [
  allowOnlyFields('name', 'description'),
  (mode === 'create' ? body('name') : body('name').optional())
    .isString().withMessage('Project name is required').bail()
    .trim().notEmpty().withMessage('Project name is required')
    .isLength({ max: 200 }).withMessage('Project name must be 200 characters or fewer')
    .matches(NO_CONTROL_CHARS).withMessage('Project name cannot contain line breaks'),
  body('description').optional({ values: 'null' })
    .isString().withMessage('Description must be text').bail()
    .trim().isLength({ max: 5000 }).withMessage('Description must be 5000 characters or fewer'),
];

router.use(authenticate);

router.get('/', projectController.getAll);

router.post(
  '/',
  projectFields('create'),
  validateRequest,
  projectController.create
);

router.get('/:projectId', requireProjectAccess(), projectController.getById);

router.put(
  '/:projectId',
  requireProjectAccess(Role.ADMIN),
  projectFields('update'),
  validateRequest,
  projectController.update
);

router.delete('/:projectId', requireProjectAccess(Role.OWNER), projectController.delete);

// An invitation grants MEMBER or ADMIN, never OWNER (and only the owner can invite an ADMIN).
router.post(
  '/:projectId/members',
  requireProjectAccess(Role.ADMIN),
  [
    body('email').trim().toLowerCase().isEmail(),
    body('role').optional().isIn([Role.MEMBER, Role.ADMIN]).withMessage('Role must be MEMBER or ADMIN'),
  ],
  validateRequest,
  projectController.inviteMember
);

router.post(
  '/invitations/accept',
  [invitationToken()],
  validateRequest,
  projectController.acceptInvitation
);

router.post(
  '/invitations/decline',
  [invitationToken()],
  validateRequest,
  projectController.declineInvitation
);

router.post('/invitations/:invitationId/accept', projectController.acceptInvitationById);
router.post('/invitations/:invitationId/decline', projectController.declineInvitationById);

// Cancel a pending invitation, or send it again with another 7 days (expired ones too).
router.delete(
  '/:projectId/invitations/:invitationId',
  requireProjectAccess(Role.ADMIN),
  projectController.cancelInvitation
);

router.post(
  '/:projectId/invitations/:invitationId/resend',
  requireProjectAccess(Role.ADMIN),
  projectController.resendInvitation
);

router.delete(
  '/:projectId/members/:userId',
  requireProjectAccess(Role.ADMIN),
  projectController.removeMember
);

export default router;
