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

/**
 * Membership of the project in the URL, with at least `minRole`. A deleted project is archived: for its members it
 * no longer exists (404), except where `allowArchived` (its owner restores it there).
 */
export const requireProjectAccess = (minRole?: Role, { allowArchived = false } = {}) => forwardErrors(async (req, res, next) => {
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
    include: { project: { select: { archivedAt: true } } },
  });

  if (!member) {
    sendError(res, 'Forbidden — not a project member', 403);
    return;
  }

  if (member.project?.archivedAt && !allowArchived) {
    sendError(res, 'Project not found', 404);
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

/**
 * A task ID alone says nothing about the project: only return the task if it belongs to this one. A deleted
 * (archived) task is found only when `archived` (to restore it).
 */
const findTaskInProject = (taskId: string, projectId: string, archived = false) =>
  prisma.task.findFirst({
    where: { id: taskId, projectId, archivedAt: archived ? { not: null } : null },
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
const taskAccess = (archived: boolean) => forwardErrors(async (req, res, next) => {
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

  const task = await findTaskInProject(taskId, projectId, archived);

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

export const requireTaskAccess = taskAccess(false);

/** The same rule, for a task that was deleted (archived): whoever could delete it can restore it. */
export const requireArchivedTaskAccess = taskAccess(true);

/**
 * The same rule for several tasks at once (`taskIds` in the body, already validated as a list of IDs): every one
 * must belong to the project in the URL (404 otherwise), and a MEMBER must have created, or be assigned to, every
 * one of them (403 otherwise). All of them or none: nothing is changed when one of them fails.
 */
const tasksAccess = (archived: boolean) => forwardErrors(async (req, res, next) => {
  const { projectId } = req.params;
  const userId = req.auth?.sub;
  const taskIds = [...new Set(req.body?.taskIds as string[])];

  if (!userId || !projectId) {
    sendError(res, 'Unauthorized', 401);
    return;
  }

  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });

  if (!member) {
    sendError(res, 'Forbidden', 403);
    return;
  }

  const tasks = await prisma.task.findMany({
    where:  { id: { in: taskIds }, projectId, archivedAt: archived ? { not: null } : null },
    select: { creatorId: true, assignees: { select: { userId: true } } },
  });

  if (tasks.length !== taskIds.length) {
    sendError(res, 'Alguna de las tareas elegidas ya no está en el proyecto. Recarga la lista y vuelve a intentarlo.', 404);
    return;
  }

  const ownOnly = !can(member.role, 'task.editAny');
  if (ownOnly && tasks.some((task) => task.creatorId !== userId && !task.assignees.some((a) => a.userId === userId))) {
    sendError(res, 'Forbidden — solo puedes modificar tus propias tareas', 403);
    return;
  }

  next();
});

export const requireTasksAccess = tasksAccess(false);

/** For several deleted (archived) tasks: whoever could delete them can restore them. */
export const requireArchivedTasksAccess = tasksAccess(true);
