import { Router } from 'express';
import authRoutes         from './auth.routes';
import projectRoutes      from './project.routes';
import taskRoutes         from './task.routes';
import myTasksRoutes      from './my-tasks.routes';
import invitationRoutes   from './invitation.routes';
import commentRoutes      from './comment.routes';
import notificationRoutes from './notification.routes';
import userRoutes         from './user.routes';
import activityRoutes     from './activity.routes';
import labelRoutes        from './label.routes';
import statsRoutes        from './stats.routes';

const router = Router();

router.get('/health', (_req, res) => res.json({ status: 'ok', timestamp: new Date() }));

router.use('/auth',              authRoutes);
router.use('/users',             userRoutes);
router.use('/projects',          projectRoutes);
router.use('/tasks',             myTasksRoutes);
router.use('/invitations',       invitationRoutes);
router.use('/projects/:projectId/tasks',                   taskRoutes);
router.use('/projects/:projectId/tasks/:taskId/comments',  commentRoutes);
router.use('/projects/:projectId/activity',               activityRoutes);
router.use('/projects/:projectId/labels',                 labelRoutes);
router.use('/projects/:projectId/stats',                  statsRoutes);
router.use('/notifications',     notificationRoutes);

export default router;
