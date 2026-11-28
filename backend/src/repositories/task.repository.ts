import { TaskStatus, TaskPriority } from '@prisma/client';
import { prisma } from '../config/database.config';
import { ICreateTaskDto, IUpdateTaskDto } from '../interfaces/task.interface';

const userSelect = { id: true, name: true, email: true, avatarUrl: true, createdAt: true };

const taskInclude = {
  assignees: { include: { user: { select: userSelect } } },
  creator:   { select: userSelect },
  labels:    { include: { label: true } },
  _count:    { select: { comments: true } },
};

// Single tasks are always read and written through their project: an ID that belongs to another project
// matches nothing.
export const taskRepository = {
  findById: (id: string, projectId: string) =>
    prisma.task.findFirst({ where: { id, projectId }, include: taskInclude }),

  findByProject: (
    projectId: string,
    filters?: { status?: TaskStatus; priority?: TaskPriority; assigneeId?: string; search?: string }
  ) =>
    prisma.task.findMany({
      where: {
        projectId,
        ...(filters?.status   && { status: filters.status }),
        ...(filters?.priority && { priority: filters.priority }),
        ...(filters?.assigneeId && { assignees: { some: { userId: filters.assigneeId } } }),
        ...(filters?.search   && { title: { contains: filters.search, mode: 'insensitive' } }),
      },
      include: taskInclude,
      orderBy: [{ status: 'asc' }, { position: 'asc' }],
    }),

  create: (projectId: string, creatorId: string, data: ICreateTaskDto) =>
    prisma.task.create({
      data: {
        title:       data.title,
        description: data.description,
        status:      data.status,
        priority:    data.priority,
        dueDate:     data.dueDate ? new Date(data.dueDate) : undefined,
        projectId,
        creatorId,
        ...(data.assigneeIds?.length && {
          assignees: { create: data.assigneeIds.map((userId) => ({ userId })) },
        }),
        ...(data.labelIds?.length && {
          labels: { create: data.labelIds.map((labelId) => ({ labelId })) },
        }),
      },
      include: taskInclude,
    }),

  update: (id: string, projectId: string, data: IUpdateTaskDto) =>
    prisma.task.update({
      where: { id, projectId },
      data: {
        ...(data.title       !== undefined && { title: data.title }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.status      !== undefined && { status: data.status }),
        ...(data.priority    !== undefined && { priority: data.priority }),
        ...(data.dueDate     !== undefined && { dueDate: data.dueDate ? new Date(data.dueDate) : null }),
        ...(data.position    !== undefined && { position: data.position }),
        ...(data.assigneeIds !== undefined && {
          assignees: {
            deleteMany: {},
            create: data.assigneeIds.map((userId) => ({ userId })),
          },
        }),
      },
      include: taskInclude,
    }),

  delete: (id: string, projectId: string) =>
    prisma.task.delete({ where: { id, projectId } }),
};
