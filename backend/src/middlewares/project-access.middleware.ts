import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database.config';
import { Role } from '@prisma/client';
import { sendError } from '../utils/response.utils';

const hierarchy: Role[] = [Role.MEMBER, Role.ADMIN, Role.OWNER];

export const requireProjectAccess = (minRole?: Role) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const projectId = req.params['projectId'];
    const userId = req.auth?.sub;

    if (!userId || !projectId) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
    });

    if (!member) {
      sendError(res, 'Forbidden — not a project member', 403);
      return;
    }

    if (minRole) {
      const memberLevel  = hierarchy.indexOf(member.role);
      const requiredLevel = hierarchy.indexOf(minRole);

      if (memberLevel < requiredLevel) {
        sendError(res, 'Forbidden — insufficient permissions', 403);
        return;
      }
    }

    next();
  };
};

/** MEMBER can only update/delete tasks they created or are assigned to. ADMIN/OWNER unrestricted. */
export const requireTaskAccess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const { taskId, projectId } = req.params;
  const userId = req.auth?.sub;

  if (!userId || !taskId || !projectId) {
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

  const memberLevel = hierarchy.indexOf(member.role);
  const adminLevel  = hierarchy.indexOf(Role.ADMIN);

  // ADMIN/OWNER can modify any task
  if (memberLevel >= adminLevel) {
    next();
    return;
  }

  // MEMBER: must be creator or assignee
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { assignees: { select: { userId: true } } },
  });

  if (!task) {
    sendError(res, 'Task not found', 404);
    return;
  }

  const isCreator  = task.creatorId === userId;
  const isAssignee = task.assignees.some((a) => a.userId === userId);

  if (!isCreator && !isAssignee) {
    sendError(res, 'Forbidden — solo puedes modificar tus propias tareas', 403);
    return;
  }

  next();
};
