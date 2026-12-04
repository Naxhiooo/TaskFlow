import { prisma } from '../config/database.config';

// Labels belong to one project: single labels are always read and written through it.
export const labelRepository = {
  findByProject: (projectId: string) =>
    prisma.label.findMany({ where: { projectId }, orderBy: { name: 'asc' } }),

  findById: (id: string, projectId: string) =>
    prisma.label.findFirst({ where: { id, projectId } }),

  countInProject: (ids: string[], projectId: string) =>
    prisma.label.count({ where: { id: { in: ids }, projectId } }),

  create: (projectId: string, name: string, color: string) =>
    prisma.label.create({ data: { projectId, name, color } }),

  update: (id: string, projectId: string, name: string, color: string) =>
    prisma.label.update({ where: { id, projectId }, data: { name, color } }),

  delete: (id: string, projectId: string) =>
    prisma.label.delete({ where: { id, projectId } }),

  /** The IDs of the tasks that carry the label. */
  taskIdsWith: async (labelId: string): Promise<string[]> =>
    (await prisma.taskLabel.findMany({ where: { labelId }, select: { taskId: true } })).map((link) => link.taskId),

  addToTask: (taskId: string, labelId: string) =>
    prisma.taskLabel.upsert({
      where:  { taskId_labelId: { taskId, labelId } },
      create: { taskId, labelId },
      update: {},
    }),

  removeFromTask: (taskId: string, labelId: string, projectId: string) =>
    prisma.taskLabel.deleteMany({ where: { taskId, labelId, task: { projectId } } }),
};
