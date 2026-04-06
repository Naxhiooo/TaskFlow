import { prisma } from '../config/database.config';

const authorSelect = {
  select: { id: true, name: true, email: true, avatarUrl: true, createdAt: true },
};

export const commentRepository = {
  findByTask: (taskId: string) =>
    prisma.comment.findMany({
      where:   { taskId },
      include: { author: authorSelect },
      orderBy: { createdAt: 'asc' },
    }),

  create: (taskId: string, authorId: string, content: string) =>
    prisma.comment.create({
      data:    { taskId, authorId, content },
      include: { author: authorSelect },
    }),

  update: (id: string, content: string) =>
    prisma.comment.update({
      where:   { id },
      data:    { content },
      include: { author: authorSelect },
    }),

  delete: (id: string) =>
    prisma.comment.delete({ where: { id } }),

  findById: (id: string) =>
    prisma.comment.findUnique({ where: { id } }),
};
