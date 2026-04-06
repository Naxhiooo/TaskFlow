import { Role } from '@prisma/client';
import { prisma } from '../config/database.config';
import crypto from 'crypto';

const EXPIRY_DAYS = 7;

export const invitationRepository = {
  create: (projectId: string, email: string, role: Role) => {
    const token     = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + EXPIRY_DAYS * 24 * 60 * 60 * 1000);
    return prisma.projectInvitation.create({
      data: { token, projectId, email, role, expiresAt },
    });
  },

  findByToken: (token: string) =>
    prisma.projectInvitation.findUnique({
      where: { token },
      include: { project: true },
    }),

  findById: (id: string) =>
    prisma.projectInvitation.findUnique({
      where: { id },
      include: { project: true },
    }),

  findPendingByProject: (projectId: string) =>
    prisma.projectInvitation.findMany({
      where: { projectId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    }),

  findPendingByEmail: (email: string) =>
    prisma.projectInvitation.findFirst({
      where: { email, status: 'PENDING' },
    }),

  updateStatus: (id: string, status: 'ACCEPTED' | 'DECLINED') =>
    prisma.projectInvitation.update({ where: { id }, data: { status } }),

  deleteByProjectAndEmail: (projectId: string, email: string) =>
    prisma.projectInvitation.deleteMany({ where: { projectId, email } }),
};
