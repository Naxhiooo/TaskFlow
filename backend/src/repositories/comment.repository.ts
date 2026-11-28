import { prisma } from '../config/database.config';

const authorSelect = {
  select: { id: true, name: true, email: true, avatarUrl: true, createdAt: true },
};

// Comments are always reached through their task, and the task through its project, so IDs taken from
// another task or project match nothing.
export const commentRepository = {
  findByTask: (taskId: string, projectId: string) =>
    prisma.comment.findMany({
      where:   { taskId, task: { projectId } },
      include: { author: authorSelect },
      orderBy: { createdAt: 'asc' },
    }),

  create: (taskId: string, authorId: string, content: string) =>
    prisma.comment.create({
      data:    { taskId, authorId, content },
      include: { author: authorSelect },
    }),

  update: (id: string, taskId: string, content: string) =>
    prisma.comment.update({
      where:   { id, taskId },
      data:    { content },
      include: { author: authorSelect },
    }),

  delete: (id: string, taskId: string) =>
    prisma.comment.delete({ where: { id, taskId } }),

  findById: (id: string, taskId: string, projectId: string) =>
    prisma.comment.findFirst({ where: { id, taskId, task: { projectId } } }),
};
