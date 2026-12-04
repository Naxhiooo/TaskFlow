import { Role } from '@prisma/client';
import { prisma } from '../config/database.config';
import crypto from 'crypto';

const EXPIRY_DAYS = 7;

const expiryFromNow = () => new Date(Date.now() + EXPIRY_DAYS * 24 * 60 * 60 * 1000);

export const invitationRepository = {
  create: (projectId: string, email: string, role: Role) => {
    const token = crypto.randomBytes(32).toString('hex');
    return prisma.projectInvitation.create({
      data: { token, projectId, email, role, expiresAt: expiryFromNow() },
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

  /** Every invitation to this address that can still be accepted, with its project's name. */
  findActiveForEmail: (email: string) =>
    prisma.projectInvitation.findMany({
      where:   { email, status: 'PENDING', expiresAt: { gt: new Date() }, project: { archivedAt: null } },
      include: { project: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    }),

  /** The invitation of this address to this project that can still be accepted. */
  findActiveByProjectAndEmail: (projectId: string, email: string) =>
    prisma.projectInvitation.findFirst({
      where: { projectId, email, status: 'PENDING', expiresAt: { gt: new Date() } },
    }),

  /** A pending invitation of this project, expired or not. */
  findPendingInProject: (id: string, projectId: string) =>
    prisma.projectInvitation.findFirst({ where: { id, projectId, status: 'PENDING' } }),

  /** The expired invitations of this address to this project: a new one replaces them. */
  deleteExpired: (projectId: string, email: string) =>
    prisma.projectInvitation.deleteMany({
      where: { projectId, email, status: 'PENDING', expiresAt: { lte: new Date() } },
    }),

  /** Another EXPIRY_DAYS from now, also for an invitation that had expired. */
  extend: (id: string) =>
    prisma.projectInvitation.update({ where: { id }, data: { expiresAt: expiryFromNow() } }),

  delete: (id: string) =>
    prisma.projectInvitation.delete({ where: { id } }),

  updateStatus: (id: string, status: 'ACCEPTED' | 'DECLINED') =>
    prisma.projectInvitation.update({ where: { id }, data: { status } }),

  deleteByProjectAndEmail: (projectId: string, email: string) =>
    prisma.projectInvitation.deleteMany({ where: { projectId, email } }),
};
