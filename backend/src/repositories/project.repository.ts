import { Role } from '@prisma/client';
import { prisma } from '../config/database.config';

const memberInclude = {
  user: { select: { id: true, name: true, email: true, avatarUrl: true, createdAt: true } },
};

const projectInclude = {
  members:     { include: memberInclude },
  // Never the token: it is the secret in the invitation link and only travels in the invitee's email.
  invitations: {
    where:   { status: 'PENDING' as const },
    orderBy: { createdAt: 'desc' as const },
    select:  { id: true, email: true, role: true, status: true, expiresAt: true, createdAt: true },
  },
};

export const projectRepository = {
  findById: (id: string) =>
    prisma.project.findUnique({ where: { id }, include: projectInclude }),

  /** ID and name of the projects among `ids` that the user is a member of. */
  findNamesForMember: async (userId: string, ids: string[]): Promise<Array<{ id: string; name: string }>> =>
    ids.length
      ? prisma.project.findMany({
        where: { id: { in: ids }, archivedAt: null, members: { some: { userId } } }, select: { id: true, name: true },
      })
      : [],

  findBySlug: (slug: string) =>
    prisma.project.findUnique({ where: { slug } }),

  findByUserId: async (userId: string) => {
    const projects = await prisma.project.findMany({
      where: { archivedAt: null, members: { some: { userId } } },
      include: { members: { include: memberInclude }, _count: { select: { tasks: { where: { archivedAt: null } } } } },
      orderBy: { updatedAt: 'desc' },
    });
    if (!projects.length) return [];
    // Deleted (archived) tasks do not count.
    const doneCounts = await prisma.task.groupBy({
      by: ['projectId'],
      where: { projectId: { in: projects.map((p) => p.id) }, status: 'DONE', archivedAt: null },
      _count: { id: true },
    });
    const doneMap = Object.fromEntries(doneCounts.map((r) => [r.projectId, r._count.id]));
    return projects.map((p) => ({ ...p, doneTasksCount: doneMap[p.id] ?? 0 }));
  },

  /** Deleting a project archives it: hidden from everyone until its owner restores it or the purge removes it. */
  archive: (id: string) =>
    prisma.project.update({ where: { id }, data: { archivedAt: new Date() }, select: { id: true, archivedAt: true } }),

  restore: (id: string) =>
    prisma.project.update({ where: { id }, data: { archivedAt: null }, select: { id: true, name: true, archivedAt: true } }),

  /** The deleted projects the user owns, the latest first. */
  findArchivedOwnedBy: (userId: string) =>
    prisma.project.findMany({
      where:   { archivedAt: { not: null }, members: { some: { userId, role: Role.OWNER } } },
      select:  { id: true, name: true, description: true, archivedAt: true },
      orderBy: { archivedAt: 'desc' },
    }),

  archivedIdsBefore: async (cutoff: Date): Promise<string[]> =>
    (await prisma.project.findMany({ where: { archivedAt: { lt: cutoff } }, select: { id: true } })).map((p) => p.id),

  // Prisma applies relation fields in `data` (members, tasks, labels…) as nested writes, so only the
  // project's own columns are copied, whatever object the caller passes. Its owner joins in the same write: a
  // project never exists without one.
  create: (data: { name: string; description?: string | null; slug: string }, ownerId: string) =>
    prisma.project.create({
      data: {
        name: data.name, description: data.description, slug: data.slug,
        members: { create: { userId: ownerId, role: Role.OWNER } },
      },
    }),

  update: (id: string, data: { name?: string; description?: string | null }) =>
    prisma.project.update({ where: { id }, data: { name: data.name, description: data.description } }),

  delete: (id: string) =>
    prisma.project.delete({ where: { id } }),

  findMember: (projectId: string, userId: string) =>
    prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } }),

  /** The projects among `projectIds` the user is a member of. */
  projectIdsOfMember: async (userId: string, projectIds: string[]): Promise<string[]> => {
    if (!projectIds.length) return [];
    const rows = await prisma.projectMember.findMany({
      where:  { userId, projectId: { in: projectIds } },
      select: { projectId: true },
    });
    return rows.map((r) => r.projectId);
  },

  /** The subset of `userIds` that are members of the project. */
  filterMemberIds: async (projectId: string, userIds: string[]): Promise<string[]> => {
    if (!userIds.length) return [];
    const rows = await prisma.projectMember.findMany({
      where:  { projectId, userId: { in: userIds } },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  },

  /** The projects among `projectIds` with a member called `name`. */
  projectIdsWithMemberNamed: async (projectIds: string[], name: string): Promise<string[]> => {
    if (!projectIds.length) return [];
    const rows = await prisma.projectMember.findMany({
      where:    { projectId: { in: projectIds }, user: { name } },
      select:   { projectId: true },
      distinct: ['projectId'],
    });
    return rows.map((r) => r.projectId);
  },

  updateMemberRole: (projectId: string, userId: string, role: Role) =>
    prisma.projectMember.update({
      where: { projectId_userId: { projectId, userId } },
      data: { role },
    }),

  /**
   * The owner hands the project over and stays as ADMIN, both or neither: a project always has exactly one
   * owner. False when `fromUserId` is no longer the owner or `toUserId` no longer a member (nothing changes).
   */
  transferOwnership: async (projectId: string, fromUserId: string, toUserId: string): Promise<boolean> => {
    const NOT_DONE = 'transfer-not-done';
    try {
      await prisma.$transaction(async (tx) => {
        const demoted = await tx.projectMember.updateMany({
          where: { projectId, userId: fromUserId, role: Role.OWNER }, data: { role: Role.ADMIN },
        });
        const promoted = await tx.projectMember.updateMany({
          where: { projectId, userId: toUserId, role: { not: Role.OWNER } }, data: { role: Role.OWNER },
        });
        if (demoted.count !== 1 || promoted.count !== 1) throw new Error(NOT_DONE);
      });
      return true;
    } catch (err) {
      if (err instanceof Error && err.message === NOT_DONE) return false;
      throw err;
    }
  },

  // Leaving a project also drops the person's assignments on its tasks (so they stop showing on the cards
  // and stop bringing notifications), and declines any invitation to it still pending for their address,
  // so it cannot be used to come back.
  removeMember: (projectId: string, userId: string, email: string) =>
    prisma.$transaction([
      prisma.taskAssignee.deleteMany({ where: { userId, task: { projectId } } }),
      prisma.projectInvitation.updateMany({
        where: { projectId, email, status: 'PENDING' },
        data:  { status: 'DECLINED' },
      }),
      prisma.projectMember.delete({ where: { projectId_userId: { projectId, userId } } }),
    ]),
};
