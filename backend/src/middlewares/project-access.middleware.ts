import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database.config';
import { Role } from '@prisma/client';
import { sendError } from '../utils/response.utils';
import { isUuid } from '../utils/id.utils';
import { PERMISSIONS, ProjectAction, can, rankOf } from '../config/permissions';

type AsyncMiddleware = (req: Request, res: Response, next: NextFunction) => Promise<void>;

/**
 * Express 4 ignores the promise an async middleware returns, so a failed query here would become an
 * unhandled rejection and stop the process. Send the error to the error handler instead.
 */
const forwardErrors = (fn: AsyncMiddleware) =>
  (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };

export const requireProjectAccess = (minRole?: Role) => forwardErrors(async (req, res, next) => {
  const projectId = req.params['projectId'];
  const userId = req.auth?.sub;

  if (!userId || !projectId) {
    sendError(res, 'Unauthorized', 401);
    return;
  }

  if (!isUuid(projectId)) {
    sendError(res, 'Project not found', 404);
    return;
  }

  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });

  if (!member) {
    sendError(res, 'Forbidden — not a project member', 403);
    return;
  }

  if (minRole && rankOf(member.role) < rankOf(minRole)) {
    sendError(res, 'Forbidden — insufficient permissions', 403);
    return;
  }

  next();
});

/** Membership with the role that the permission table (config/permissions.ts) asks for the action. */
export const requirePermission = (action: ProjectAction) => requireProjectAccess(PERMISSIONS[action]);

/** A task ID alone says nothing about the project: only return the task if it belongs to this one. */
const findTaskInProject = (taskId: string, projectId: string) =>
  prisma.task.findFirst({
    where: { id: taskId, projectId },
    select: { creatorId: true, assignees: { select: { userId: true } } },
  });

/**
 * requireProjectAccess only proves membership of the project in the URL. Every route that also takes a
 * :taskId needs this check (or requireTaskAccess, which includes it), so the task must be part of that
 * project.
 */
export const requireTaskInProject = forwardErrors(async (req, res, next) => {
  const { taskId, projectId } = req.params;

  if (!isUuid(taskId) || !isUuid(projectId) || !(await findTaskInProject(taskId, projectId))) {
    sendError(res, 'Task not found', 404);
    return;
  }

  next();
});

/**
 * The task must belong to the project in the URL. MEMBER can only modify tasks they created or are
 * assigned to; ADMIN/OWNER can modify any task of the project.
 */
export const requireTaskAccess = forwardErrors(async (req, res, next) => {
  const { taskId, projectId } = req.params;
  const userId = req.auth?.sub;

  if (!userId || !taskId || !projectId) {
    sendError(res, 'Unauthorized', 401);
    return;
  }

  if (!isUuid(taskId) || !isUuid(projectId)) {
    sendError(res, 'Task not found', 404);
    return;
  }

  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });

  if (!member) {
    sendError(res, 'Forbidden', 403);
    return;
  }

  const task = await findTaskInProject(taskId, projectId);

  if (!task) {
    sendError(res, 'Task not found', 404);
    return;
  }

  // ADMIN/OWNER can modify any task of the project
  if (can(member.role, 'task.editAny')) {
    next();
    return;
  }

  // MEMBER: must be creator or assignee
  const isCreator  = task.creatorId === userId;
  const isAssignee = task.assignees.some((a) => a.userId === userId);

  if (!isCreator && !isAssignee) {
    sendError(res, 'Forbidden — solo puedes modificar tus propias tareas', 403);
    return;
  }

  next();
});
