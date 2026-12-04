import { Prisma, TaskStatus, TaskPriority } from '@prisma/client';
import { prisma } from '../config/database.config';
import { ICreateTaskDto, IUpdateTaskDto } from '../interfaces/task.interface';
import { dueDateFromDay } from '../utils/date.utils';

const userSelect = { id: true, name: true, email: true, avatarUrl: true, createdAt: true };

/** Room for anyone's real list of open tasks, not for an unbounded one. */
const MY_TASKS_LIMIT = 500;

/** Words of a search that are looked for; the rest are ignored. */
const MAX_SEARCH_WORDS = 8;

/** A word of a search as a LIKE pattern: anywhere in the text, with %, _ and \ taken literally. */
const likePattern = (word: string): string => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * The project's tasks with every word of the search in the title or the description, whatever the case or the
 * accents: "diseno login" finds "Diseño del login". unaccent() is the extension created by a migration (F81).
 */
const idsMatching = async (projectId: string, search: string): Promise<string[]> => {
  const words = search.split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS);
  const everyWord = words.map((word) => Prisma.sql`(
    unaccent(lower(title)) LIKE unaccent(lower(${likePattern(word)}))
    OR unaccent(lower(coalesce(description, ''))) LIKE unaccent(lower(${likePattern(word)}))
  )`);
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM tasks WHERE project_id = ${projectId} AND ${Prisma.join(everyWord, ' AND ')}`;
  return rows.map((row) => row.id);
};

const taskInclude = {
  assignees: { include: { user: { select: userSelect } } },
  creator:   { select: userSelect },
  labels:    { include: { label: true } },
  _count:    { select: { comments: true } },
};

// Single tasks are always read and written through their project: an ID that belongs to another project
// matches nothing.
export const taskRepository = {
  // Deleted (archived) tasks are left out everywhere, but where restoring them.
  findById: (id: string, projectId: string) =>
    prisma.task.findFirst({ where: { id, projectId, archivedAt: null }, include: taskInclude }),

  /**
   * The tasks assigned to the user that are not done, in the projects they are a member of: the soonest due
   * first and those without a date last, the most urgent first within a day.
   */
  findOpenAssignedTo: (userId: string) =>
    prisma.task.findMany({
      where: {
        status: { not: TaskStatus.DONE },
        archivedAt: null,
        assignees: { some: { userId } },
        project: { archivedAt: null, members: { some: { userId } } },
      },
      select: {
        id: true, title: true, status: true, priority: true, dueDate: true, projectId: true, updatedAt: true,
        project: { select: { id: true, name: true } },
      },
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { priority: 'desc' }, { createdAt: 'asc' }],
      take: MY_TASKS_LIMIT,
    }),

  /**
   * For the due-date reminders: the open tasks due between two days (both included) that someone is assigned to, in
   * live projects, with what the reminder and the email need.
   */
  findDueForReminders: (from: Date, to: Date) =>
    prisma.task.findMany({
      where: {
        archivedAt: null,
        status: { not: TaskStatus.DONE },
        dueDate: { gte: from, lte: to },
        project: { archivedAt: null },
        assignees: { some: {} },
      },
      select: {
        id: true, title: true, dueDate: true, projectId: true,
        project:   { select: { name: true } },
        assignees: { select: { user: { select: { id: true, name: true, email: true } } } },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
    }),

  findManyByIds: (ids: string[], projectId: string) =>
    prisma.task.findMany({ where: { id: { in: ids }, projectId, archivedAt: null }, include: taskInclude }),

  /** The IDs of the project's tasks the user is assigned to. */
  idsAssignedTo: async (userId: string, projectId: string): Promise<string[]> =>
    (await prisma.task.findMany({ where: { projectId, archivedAt: null, assignees: { some: { userId } } }, select: { id: true } }))
      .map((task) => task.id),

  findByProject: async (
    projectId: string,
    filters?: { status?: TaskStatus; priority?: TaskPriority; assigneeId?: string; search?: string }
  ) => {
    const search = filters?.search?.trim();
    const matching = search ? await idsMatching(projectId, search) : undefined;
    return prisma.task.findMany({
      where: {
        projectId,
        archivedAt: null,
        ...(filters?.status   && { status: filters.status }),
        ...(filters?.priority && { priority: filters.priority }),
        ...(filters?.assigneeId && { assignees: { some: { userId: filters.assigneeId } } }),
        ...(matching && { id: { in: matching } }),
      },
      include: taskInclude,
      orderBy: [{ status: 'asc' }, { position: 'asc' }],
    });
  },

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
        where: { id, projectId, archivedAt: null, ...version },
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
      return tx.task.findFirst({ where: { id, projectId, archivedAt: null }, include: taskInclude });
    }),

  /** Deleting a task archives it. False when it was not there, or was already deleted. */
  archive: async (id: string, projectId: string): Promise<boolean> =>
    (await prisma.task.updateMany({ where: { id, projectId, archivedAt: null }, data: { archivedAt: new Date() } })).count === 1,

  /** False when there was no deleted task with that ID in the project. */
  restore: async (id: string, projectId: string): Promise<boolean> =>
    (await prisma.task.updateMany({ where: { id, projectId, archivedAt: { not: null } }, data: { archivedAt: null } })).count === 1,

  archivedIdsBefore: async (cutoff: Date): Promise<string[]> =>
    (await prisma.task.findMany({ where: { archivedAt: { lt: cutoff } }, select: { id: true } })).map((task) => task.id),

  /** For good, with their comments, labels and assignments (the purge of archived tasks). */
  purge: (ids: string[]) =>
    prisma.task.deleteMany({ where: { id: { in: ids }, archivedAt: { not: null } } }),
};
