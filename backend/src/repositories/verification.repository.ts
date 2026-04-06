import { prisma } from '../config/database.config';
import crypto from 'crypto';

const TOKEN_EXPIRY_HOURS = 24;

export const verificationRepository = {
  create: (userId: string) => {
    const token     = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_HOURS * 60 * 60 * 1000);
    return prisma.emailVerification.create({ data: { token, userId, expiresAt } });
  },

  findByToken: (token: string) =>
    prisma.emailVerification.findUnique({ where: { token }, include: { user: true } }),

  deleteByUserId: (userId: string) =>
    prisma.emailVerification.deleteMany({ where: { userId } }),
};
