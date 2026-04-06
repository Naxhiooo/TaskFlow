import { prisma } from '../config/database.config';

export const labelRepository = {
  findByProject: (projectId: string) =>
    prisma.label.findMany({ where: { projectId }, orderBy: { name: 'asc' } }),

  findById: (id: string) =>
    prisma.label.findUnique({ where: { id } }),

  create: (projectId: string, name: string, color: string) =>
    prisma.label.create({ data: { projectId, name, color } }),

  update: (id: string, name: string, color: string) =>
    prisma.label.update({ where: { id }, data: { name, color } }),

  delete: (id: string) =>
    prisma.label.delete({ where: { id } }),

  addToTask: (taskId: string, labelId: string) =>
    prisma.taskLabel.upsert({
      where:  { taskId_labelId: { taskId, labelId } },
      create: { taskId, labelId },
      update: {},
    }),

  removeFromTask: (taskId: string, labelId: string) =>
    prisma.taskLabel.deleteMany({ where: { taskId, labelId } }),
};
