import { Role } from '@prisma/client';
import { prisma } from '../config/database.config';

const memberInclude = {
  user: { select: { id: true, name: true, email: true, avatarUrl: true, createdAt: true } },
};

const projectInclude = {
  members:     { include: memberInclude },
  invitations: { where: { status: 'PENDING' as const }, orderBy: { createdAt: 'desc' as const } },
};

export const projectRepository = {
  findById: (id: string) =>
    prisma.project.findUnique({ where: { id }, include: projectInclude }),

  findBySlug: (slug: string) =>
    prisma.project.findUnique({ where: { slug } }),

  findByUserId: async (userId: string) => {
    const projects = await prisma.project.findMany({
      where: { members: { some: { userId } } },
      include: { members: { include: memberInclude }, _count: { select: { tasks: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    if (!projects.length) return [];
    const doneCounts = await prisma.task.groupBy({
      by: ['projectId'],
      where: { projectId: { in: projects.map((p) => p.id) }, status: 'DONE' },
      _count: { id: true },
    });
    const doneMap = Object.fromEntries(doneCounts.map((r) => [r.projectId, r._count.id]));
    return projects.map((p) => ({ ...p, doneTasksCount: doneMap[p.id] ?? 0 }));
  },

  create: (data: { name: string; description?: string; slug: string }) =>
    prisma.project.create({ data }),

  update: (id: string, data: Partial<{ name: string; description: string }>) =>
    prisma.project.update({ where: { id }, data }),

  delete: (id: string) =>
    prisma.project.delete({ where: { id } }),

  addMember: (projectId: string, userId: string, role: Role = Role.MEMBER) =>
    prisma.projectMember.create({ data: { projectId, userId, role } }),

  findMember: (projectId: string, userId: string) =>
    prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } }),

  updateMemberRole: (projectId: string, userId: string, role: Role) =>
    prisma.projectMember.update({
      where: { projectId_userId: { projectId, userId } },
      data: { role },
    }),

  removeMember: (projectId: string, userId: string) =>
    prisma.projectMember.delete({ where: { projectId_userId: { projectId, userId } } }),
};
