import { Router } from 'express';
import { body } from 'express-validator';
import { userController } from '../controllers/user.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { NO_CONTROL_CHARS, allowOnlyFields, validateRequest } from '../middlewares/validation.middleware';
import { CONFIGURABLE_TYPES } from '../services/notification-preference.service';
import { accountDeletionRateLimit, passwordRateLimit } from '../middlewares/rate-limit.middleware';
import { avatarUpload } from '../config/upload.config';

const router = Router();

router.use(authenticate);

router.get('/me', userController.getMe);

// Multipart: the validators run after the upload middleware has parsed the fields into req.body.
router.patch(
  '/me',
  avatarUpload,
  [
    body('name').optional().isString().withMessage('Name must be text').bail()
      .trim().isLength({ max: 100 }).withMessage('Name must be 100 characters or fewer')
      .matches(NO_CONTROL_CHARS).withMessage('Name cannot contain line breaks'),
  ],
  validateRequest,
  userController.updateMe,
);

// What the user wants to be told, and how: per type (the bell, and the daily email of due-date reminders), and the
// projects they muted.
router.get('/me/notification-preferences', userController.getNotificationPreferences);

router.put(
  '/me/notification-preferences',
  [
    allowOnlyFields('types', 'mutedProjectIds'),
    body('types').optional().isArray({ max: CONFIGURABLE_TYPES.length }).withMessage('types must be a list'),
    body('types.*.type').isIn([...CONFIGURABLE_TYPES]).withMessage('Unknown notification type'),
    body('types.*.inApp').custom((value) => typeof value === 'boolean').withMessage('inApp must be true or false'),
    body('types.*.email').optional({ values: 'null' }).custom((value) => typeof value === 'boolean').withMessage('email must be true or false'),
    body('mutedProjectIds').optional().isArray({ max: 500 }).withMessage('mutedProjectIds must be a list'),
    body('mutedProjectIds.*').isUUID().withMessage('mutedProjectIds must contain project IDs'),
  ],
  validateRequest,
  userController.updateNotificationPreferences,
);

router.patch(
  '/me/password',
  passwordRateLimit,
  [
    body('currentPassword').isString().notEmpty().withMessage('Current password is required'),
    body('newPassword').isString().isLength({ min: 8 }).withMessage('La nueva contraseña debe tener al menos 8 caracteres.'),
  ],
  validateRequest,
  userController.changePassword,
);

// Deleting the account, confirmed with the password or, for an account without one, with its address.
router.delete(
  '/me',
  accountDeletionRateLimit,
  [
    allowOnlyFields('password', 'email'),
    body('password').optional().isString().withMessage('password must be text').bail()
      .isLength({ max: 200 }).withMessage('password is too long'),
    body('email').optional().isString().withMessage('email must be text').bail()
      .isLength({ max: 254 }).withMessage('email is too long'),
  ],
  validateRequest,
  userController.deleteMe,
);

export default router;
