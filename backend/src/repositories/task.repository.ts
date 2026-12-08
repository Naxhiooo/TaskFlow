import { Prisma, TaskStatus, TaskPriority } from '@prisma/client';
import { prisma } from '../config/database.config';
import { IBulkTaskChange, ICreateTaskDto, IUpdateTaskDto } from '../interfaces/task.interface';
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

// No _count of comments here: in an include, PostgreSQL grouped the whole comments table on every read of a board.
// withCommentCounts counts them for the tasks read, and only those.
const taskInclude = {
  assignees: { include: { user: { select: userSelect } } },
  creator:   { select: userSelect },
  labels:    { include: { label: true } },
};

type Db = Prisma.TransactionClient;

/** The tasks with their number of comments, as `_count.comments`: one grouped query for all of them. */
const withCommentCounts = async <T extends { id: string }>(tasks: T[], db: Db = prisma): Promise<Array<T & { _count: { comments: number } }>> => {
  const counts = tasks.length
    ? await db.comment.groupBy({ by: ['taskId'], where: { taskId: { in: tasks.map((task) => task.id) } }, _count: { _all: true } })
    : [];
  const byTask = new Map(counts.map((count) => [count.taskId, count._count._all]));
  return tasks.map((task) => ({ ...task, _count: { comments: byTask.get(task.id) ?? 0 } }));
};

const withCommentCount = async <T extends { id: string }>(task: T | null, db: Db = prisma) =>
  (task ? (await withCommentCounts([task], db))[0] : null);

/** A column's order: by position, and the oldest first, then by ID, when two share one. */
const COLUMN_ORDER: Prisma.TaskOrderByWithRelationInput[] = [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }];

/** Where a task is in its column after a move. */
export interface IColumnPosition { id: string; position: number }

/** Two moves into one column, or a move and a new task, wait for each other: one lock per column, until the commit. */
const lockColumn = (tx: Db, projectId: string, status: TaskStatus) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`taskflow:column:${projectId}:${status}`}))`;

/**
 * Puts the tasks, in this order, at `index` of their column ('end': after the last one) and numbers the column
 * 0, 1, 2… in its order, hidden tasks included. Answers the tasks whose position changed, the moved ones among them.
 */
const placeInColumn = async (tx: Db, projectId: string, taskIds: string[], status: TaskStatus, index: number | 'end'): Promise<IColumnPosition[]> => {
  await lockColumn(tx, projectId, status);
  const others = await tx.task.findMany({
    where:   { projectId, status, archivedAt: null, id: { notIn: taskIds } },
    select:  { id: true, position: true },
    orderBy: COLUMN_ORDER,
  });
  const at = index === 'end' ? others.length : Math.min(Math.max(index, 0), others.length);
  const order = [...others.slice(0, at).map((task) => task.id), ...taskIds, ...others.slice(at).map((task) => task.id)];
  const before = new Map(others.map((task) => [task.id, task.position]));
  const changed = order.map((id, position) => ({ id, position })).filter(({ id, position }) => before.get(id) !== position);
  // One statement for the column. It leaves updated_at alone: a task that only shifted did not change, and whoever
  // is editing it can still save it.
  await tx.$executeRaw`
    UPDATE tasks AS t SET position = v.position
    FROM unnest(${changed.map((c) => c.id)}::text[], ${changed.map((c) => c.position)}::int[]) AS v(id, position)
    WHERE t.id = v.id`;
  return changed;
};

/**
 * Locks the tasks of a change to several at once until the commit, in the order of their IDs, so two such changes
 * wait for each other instead of each holding a part. False unless every one of them is in the project, and deleted
 * (`archived`) or not.
 */
const lockTasks = async (tx: Db, ids: string[], projectId: string, archived: boolean): Promise<boolean> => {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM tasks
    WHERE id = ANY(${ids}::text[]) AND project_id = ${projectId}
      AND ${archived ? Prisma.sql`archived_at IS NOT NULL` : Prisma.sql`archived_at IS NULL`}
    ORDER BY id
    FOR UPDATE`;
  return rows.length === ids.length;
};

/** What a change to several tasks needs to know of each one as it was: for the log, and to change only what differs. */
const bulkSelect = {
  id: true, title: true, status: true, priority: true, updatedAt: true,
  assignees: { select: { userId: true, user: { select: { name: true } } } },
} satisfies Prisma.TaskSelect;

// Single tasks are always read and written through their project: an ID that belongs to another project
// matches nothing.
export const taskRepository = {
  // Deleted (archived) tasks are left out everywhere, but where restoring them.
  findById: async (id: string, projectId: string) =>
    withCommentCount(await prisma.task.findFirst({ where: { id, projectId, archivedAt: null }, include: taskInclude })),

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

  findManyByIds: async (ids: string[], projectId: string) =>
    withCommentCounts(await prisma.task.findMany({ where: { id: { in: ids }, projectId, archivedAt: null }, include: taskInclude })),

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
    return withCommentCounts(await prisma.task.findMany({
      where: {
        projectId,
        archivedAt: null,
        ...(filters?.status   && { status: filters.status }),
        ...(filters?.priority && { priority: filters.priority }),
        ...(filters?.assigneeId && { assignees: { some: { userId: filters.assigneeId } } }),
        ...(matching && { id: { in: matching } }),
      },
      include: taskInclude,
      orderBy: [{ status: 'asc' }, ...COLUMN_ORDER],
    }));
  },

  /** A new task goes to the end of its column. */
  create: (projectId: string, creatorId: string, data: ICreateTaskDto) =>
    prisma.$transaction(async (tx) => {
      const status = data.status ?? TaskStatus.TODO;
      await lockColumn(tx, projectId, status);
      const last = await tx.task.findFirst({
        where: { projectId, status, archivedAt: null }, orderBy: { position: 'desc' }, select: { position: true },
      });
      const task = await tx.task.create({
        data: {
          title:       data.title,
          description: data.description,
          status,
          priority:    data.priority,
          dueDate:     data.dueDate ? dueDateFromDay(data.dueDate) : undefined,
          position:    (last?.position ?? -1) + 1,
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
      });
      return { ...task, _count: { comments: 0 } };
    }),

  /**
   * Returns null when nothing was written: with `expectedUpdatedAt`, the task is only updated if it is still
   * that version (optimistic concurrency without a version column; a 1 ms window because updated_at goes
   * out as a JS Date). updatedAt is always moved forward, also by a write that only changes assignees or labels.
   * With `placeAt`, the task goes to that index of its column ('end': after the last one), and the column is
   * numbered again: `reordered` says which tasks got a new position.
   */
  update: (id: string, projectId: string, data: IUpdateTaskDto, expectedUpdatedAt?: Date, placeAt?: number | 'end') =>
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
      if (data.labelIds !== undefined) {
        await tx.taskLabel.deleteMany({ where: { taskId: id } });
        if (data.labelIds.length) {
          await tx.taskLabel.createMany({ data: data.labelIds.map((labelId) => ({ taskId: id, labelId })) });
        }
      }

      let reordered: IColumnPosition[] = [];
      if (placeAt !== undefined) {
        const { status } = await tx.task.findFirstOrThrow({ where: { id, projectId }, select: { status: true } });
        reordered = await placeInColumn(tx, projectId, [id], status, placeAt);
      }

      const task = await tx.task.findFirst({ where: { id, projectId, archivedAt: null }, include: taskInclude });
      return task && { task: (await withCommentCount(task, tx))!, reordered };
    }),

  /** Deleting a task archives it. False when it was not there, or was already deleted. */
  archive: async (id: string, projectId: string): Promise<boolean> =>
    (await prisma.task.updateMany({ where: { id, projectId, archivedAt: null }, data: { archivedAt: new Date() } })).count === 1,

  /** False when there was no deleted task with that ID in the project. */
  restore: async (id: string, projectId: string): Promise<boolean> =>
    (await prisma.task.updateMany({ where: { id, projectId, archivedAt: { not: null } }, data: { archivedAt: null } })).count === 1,

  /**
   * One change to several tasks, in one transaction: all of them or none (null when one of them is no longer in the
   * project). Only what differs is written: the tasks whose status changes go to the end of that column, in the
   * order given. Answers each task as it was (`before`), those that changed as they are now (`tasks`, in the order
   * given), and the positions that changed in the column they went to.
   */
  bulkUpdate: (ids: string[], projectId: string, change: IBulkTaskChange) =>
    prisma.$transaction(async (tx) => {
      // The column before the tasks: a single task moved into it holds the column while it numbers the column's
      // tasks again, so holding one of those tasks while waiting for the column could leave both waiting.
      if (change.status) await lockColumn(tx, projectId, change.status);
      if (!(await lockTasks(tx, ids, projectId, false))) return null;

      const before = await tx.task.findMany({ where: { id: { in: ids } }, select: bulkSelect });
      const byId = new Map(before.map((task) => [task.id, task]));
      const changed = new Set<string>();
      const has = (task: (typeof before)[number], userId: string) => task.assignees.some((a) => a.userId === userId);

      let reordered: IColumnPosition[] = [];
      if (change.status) {
        const moving = ids.filter((id) => byId.get(id)?.status !== change.status);
        if (moving.length) {
          await tx.task.updateMany({ where: { id: { in: moving } }, data: { status: change.status } });
          reordered = await placeInColumn(tx, projectId, moving, change.status, 'end');
          moving.forEach((id) => changed.add(id));
        }
      }
      if (change.priority) {
        const repriced = before.filter((task) => task.priority !== change.priority).map((task) => task.id);
        if (repriced.length) {
          await tx.task.updateMany({ where: { id: { in: repriced } }, data: { priority: change.priority } });
          repriced.forEach((id) => changed.add(id));
        }
      }
      if (change.assign) {
        const userId = change.assign;
        const gaining = before.filter((task) => !has(task, userId)).map((task) => task.id);
        if (gaining.length) {
          await tx.taskAssignee.createMany({ data: gaining.map((taskId) => ({ taskId, userId })), skipDuplicates: true });
          gaining.forEach((id) => changed.add(id));
        }
      }
      if (change.unassign) {
        const userId = change.unassign;
        const losing = before.filter((task) => has(task, userId)).map((task) => task.id);
        if (losing.length) {
          await tx.taskAssignee.deleteMany({ where: { taskId: { in: losing }, userId } });
          losing.forEach((id) => changed.add(id));
        }
      }
      if (!changed.size) return { before, tasks: [], reordered };

      // A new version for each one that changed, after its last one: whoever is editing one of them gets a 409 on saving.
      const latest = Math.max(...before.filter((task) => changed.has(task.id)).map((task) => task.updatedAt.getTime()));
      await tx.task.updateMany({
        where: { id: { in: [...changed] } },
        data:  { updatedAt: new Date(Math.max(Date.now(), latest + 1)) },
      });
      const after = await withCommentCounts(await tx.task.findMany({ where: { id: { in: [...changed] } }, include: taskInclude }), tx);
      const order = new Map(ids.map((id, index) => [id, index]));
      return { before, tasks: after.sort((a, b) => order.get(a.id)! - order.get(b.id)!), reordered };
    }),

  /** Deletes (archives) several tasks: all of them or none. Null when one of them is not there or already deleted. */
  archiveMany: (ids: string[], projectId: string) =>
    prisma.$transaction(async (tx) => {
      if (!(await lockTasks(tx, ids, projectId, false))) return null;
      const tasks = await tx.task.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } });
      await tx.task.updateMany({ where: { id: { in: ids } }, data: { archivedAt: new Date() } });
      return tasks;
    }),

  /** Brings several deleted tasks back: all of them or none. False when one of them is not a deleted task of the project. */
  restoreMany: (ids: string[], projectId: string): Promise<boolean> =>
    prisma.$transaction(async (tx) => {
      if (!(await lockTasks(tx, ids, projectId, true))) return false;
      await tx.task.updateMany({ where: { id: { in: ids } }, data: { archivedAt: null } });
      return true;
    }),

  archivedIdsBefore: async (cutoff: Date): Promise<string[]> =>
    (await prisma.task.findMany({ where: { archivedAt: { lt: cutoff } }, select: { id: true } })).map((task) => task.id),

  /** For good, with their comments, labels and assignments (the purge of archived tasks). */
  purge: (ids: string[]) =>
    prisma.task.deleteMany({ where: { id: { in: ids }, archivedAt: { not: null } } }),
};
