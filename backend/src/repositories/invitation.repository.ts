import { Role } from '@prisma/client';
import { prisma } from '../config/database.config';
import { notificationRepository } from './notification.repository';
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

  /**
   * Cancels a pending invitation: it goes, and with it the invitee's notification that offered it (their bell would
   * still offer to accept it), both or neither. False when it was no longer pending: accepted or declined meanwhile.
   */
  cancel: (id: string): Promise<boolean> =>
    prisma.$transaction(async (tx) => {
      const { count } = await tx.projectInvitation.deleteMany({ where: { id, status: 'PENDING' } });
      if (count) await notificationRepository.deleteForInvitation(id, tx);
      return count > 0;
    }),

  /**
   * Accepts a pending invitation and adds the member, both or neither. 'gone': it was no longer pending (accepted,
   * declined or cancelled meanwhile; accepted twice at once, it joins once). 'member': they were a member already, and
   * it is accepted all the same. 'joined': they are a member now.
   */
  accept: (id: string, projectId: string, userId: string, role: Role): Promise<'joined' | 'member' | 'gone'> =>
    prisma.$transaction(async (tx) => {
      const { count } = await tx.projectInvitation.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'ACCEPTED' } });
      if (!count) return 'gone';
      if (await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } })) return 'member';
      await tx.projectMember.create({ data: { projectId, userId, role } });
      return 'joined';
    }),

  updateStatus: (id: string, status: 'ACCEPTED' | 'DECLINED') =>
    prisma.projectInvitation.update({ where: { id }, data: { status } }),

  deleteByProjectAndEmail: (projectId: string, email: string) =>
    prisma.projectInvitation.deleteMany({ where: { projectId, email } }),
};
