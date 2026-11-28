import { Router } from 'express';
import { body } from 'express-validator';
import { userController } from '../controllers/user.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { NO_CONTROL_CHARS, validateRequest } from '../middlewares/validation.middleware';
import { passwordRateLimit } from '../middlewares/rate-limit.middleware';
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

export default router;
