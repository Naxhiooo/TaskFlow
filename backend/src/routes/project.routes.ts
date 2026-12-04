import { Router } from 'express';
import { body } from 'express-validator';
import { projectController } from '../controllers/project.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { allowOnlyFields, NO_CONTROL_CHARS, validateRequest } from '../middlewares/validation.middleware';
import { requireProjectAccess, requirePermission } from '../middlewares/project-access.middleware';
import { PERMISSIONS } from '../config/permissions';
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

// The deleted projects the user owns, which they can restore until the purge.
router.get('/archived', projectController.getArchived);

router.post(
  '/',
  projectFields('create'),
  validateRequest,
  projectController.create
);

router.get('/:projectId', requireProjectAccess(), projectController.getById);

// Who may do what: config/permissions.ts.
router.put(
  '/:projectId',
  requirePermission('project.update'),
  projectFields('update'),
  validateRequest,
  projectController.update
);

// Deleting archives the project, and takes its name, typed again, as confirmation. Its owner restores it until the
// daily purge removes it, 30 days later.
router.delete(
  '/:projectId',
  requirePermission('project.delete'),
  [
    allowOnlyFields('confirmName'),
    body('confirmName').isString().withMessage('Escribe el nombre del proyecto para confirmar.'),
  ],
  validateRequest,
  projectController.delete
);

router.post(
  '/:projectId/restore',
  requireProjectAccess(PERMISSIONS['project.delete'], { allowArchived: true }),
  projectController.restore
);

// An invitation grants MEMBER or ADMIN, never OWNER (and only the owner can invite an ADMIN).
router.post(
  '/:projectId/members',
  requirePermission('member.manage'),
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
  requirePermission('member.manage'),
  projectController.cancelInvitation
);

router.post(
  '/:projectId/invitations/:invitationId/resend',
  requirePermission('member.manage'),
  projectController.resendInvitation
);

router.delete(
  '/:projectId/members/:userId',
  requirePermission('member.manage'),
  projectController.removeMember
);

// The owner makes a member an ADMIN or a MEMBER; the OWNER role only changes hands with /transfer.
router.patch(
  '/:projectId/members/:userId',
  requirePermission('member.changeRole'),
  [
    allowOnlyFields('role'),
    body('role').isIn([Role.MEMBER, Role.ADMIN]).withMessage('Role must be MEMBER or ADMIN'),
  ],
  validateRequest,
  projectController.changeMemberRole
);

// The owner hands the project over to another member and stays as ADMIN.
router.post(
  '/:projectId/transfer',
  requirePermission('project.transfer'),
  [
    allowOnlyFields('userId'),
    body('userId').isUUID().withMessage('userId must be the ID of a member'),
  ],
  validateRequest,
  projectController.transferOwnership
);

router.post('/:projectId/leave', requirePermission('project.read'), projectController.leave);

export default router;
