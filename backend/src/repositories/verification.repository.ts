import { prisma } from '../config/database.config';
import crypto from 'crypto';

const TOKEN_EXPIRY_HOURS = 24;

class StaleVerification extends Error {}

export const verificationRepository = {
  create: (userId: string) => {
    const token     = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_HOURS * 60 * 60 * 1000);
    return prisma.emailVerification.create({ data: { token, userId, expiresAt } });
  },

  findByToken: (token: string) =>
    prisma.emailVerification.findUnique({ where: { token }, include: { user: true } }),

  findLatestByUserId: (userId: string) =>
    prisma.emailVerification.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }),

  deleteByUserId: (userId: string) =>
    prisma.emailVerification.deleteMany({ where: { userId } }),

  /**
   * Uses the link and verifies the account in one transaction, but only if both are still as they were
   * checked: the link still exists and the account still has the password that was compared. A
   * registration made in between replaces both, and then nothing changes and this returns false.
   */
  activate: async (userId: string, token: string, checkedPasswordHash: string): Promise<boolean> => {
    try {
      await prisma.$transaction(async (tx) => {
        const link = await tx.emailVerification.deleteMany({ where: { token, userId } });
        const user = await tx.user.updateMany({
          where: { id: userId, emailVerified: false, passwordHash: checkedPasswordHash },
          data:  { emailVerified: true },
        });
        if (link.count !== 1 || user.count !== 1) throw new StaleVerification();
        await tx.emailVerification.deleteMany({ where: { userId } });
      });
      return true;
    } catch (err) {
      if (err instanceof StaleVerification) return false;
      throw err;
    }
  },
};
