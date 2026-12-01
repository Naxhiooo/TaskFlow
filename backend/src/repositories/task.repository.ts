import { TaskStatus, TaskPriority } from '@prisma/client';
import { prisma } from '../config/database.config';
import { ICreateTaskDto, IUpdateTaskDto } from '../interfaces/task.interface';
import { dueDateFromDay } from '../utils/date.utils';

const userSelect = { id: true, name: true, email: true, avatarUrl: true, createdAt: true };

/** Room for anyone's real list of open tasks, not for an unbounded one. */
const MY_TASKS_LIMIT = 500;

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

  /**
   * The tasks assigned to the user that are not done, in the projects they are a member of: the soonest due
   * first and those without a date last, the most urgent first within a day.
   */
  findOpenAssignedTo: (userId: string) =>
    prisma.task.findMany({
      where: {
        status: { not: TaskStatus.DONE },
        assignees: { some: { userId } },
        project: { members: { some: { userId } } },
      },
      select: {
        id: true, title: true, status: true, priority: true, dueDate: true, projectId: true, updatedAt: true,
        project: { select: { id: true, name: true } },
      },
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { priority: 'desc' }, { createdAt: 'asc' }],
      take: MY_TASKS_LIMIT,
    }),

  findManyByIds: (ids: string[], projectId: string) =>
    prisma.task.findMany({ where: { id: { in: ids }, projectId }, include: taskInclude }),

  /** The IDs of the project's tasks the user is assigned to. */
  idsAssignedTo: async (userId: string, projectId: string): Promise<string[]> =>
    (await prisma.task.findMany({ where: { projectId, assignees: { some: { userId } } }, select: { id: true } }))
      .map((task) => task.id),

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
        dueDate:     data.dueDate ? dueDateFromDay(data.dueDate) : undefined,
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

  /**
   * Returns null when nothing was written: with `expectedUpdatedAt`, the task is only updated if it is still
   * that version (optimistic concurrency without a version column; a 1 ms window because updated_at goes
   * out as a JS Date). updatedAt is always moved forward, also by a write that only changes assignees.
   */
  update: (id: string, projectId: string, data: IUpdateTaskDto, expectedUpdatedAt?: Date) =>
    prisma.$transaction(async (tx) => {
      const version = expectedUpdatedAt && {
        updatedAt: { gte: expectedUpdatedAt, lt: new Date(expectedUpdatedAt.getTime() + 1) },
      };
      const { count } = await tx.task.updateMany({
        where: { id, projectId, ...version },
        data: {
          ...(data.title       !== undefined && { title: data.title }),
          ...(data.description !== undefined && { description: data.description }),
          ...(data.status      !== undefined && { status: data.status }),
          ...(data.priority    !== undefined && { priority: data.priority }),
          ...(data.dueDate     !== undefined && { dueDate: data.dueDate ? dueDateFromDay(data.dueDate) : null }),
          ...(data.position    !== undefined && { position: data.position }),
          updatedAt: new Date(Math.max(Date.now(), (expectedUpdatedAt?.getTime() ?? 0) + 1)),
        },
      });
      if (!count) return null;

      if (data.assigneeIds !== undefined) {
        await tx.taskAssignee.deleteMany({ where: { taskId: id } });
        if (data.assigneeIds.length) {
          await tx.taskAssignee.createMany({ data: data.assigneeIds.map((userId) => ({ taskId: id, userId })) });
        }
      }
      return tx.task.findFirst({ where: { id, projectId }, include: taskInclude });
    }),

  delete: (id: string, projectId: string) =>
    prisma.task.delete({ where: { id, projectId } }),
};
