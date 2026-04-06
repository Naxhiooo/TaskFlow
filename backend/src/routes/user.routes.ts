import { Router } from 'express';
import { userController } from '../controllers/user.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { avatarUpload } from '../config/upload.config';

const router = Router();

router.use(authenticate);

router.get('/me', userController.getMe);
router.patch('/me', avatarUpload.single('avatar'), userController.updateMe);
router.patch('/me/password', userController.changePassword);

export default router;
