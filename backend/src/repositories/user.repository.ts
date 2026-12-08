import { AuthProvider } from '@prisma/client';
import { prisma } from '../config/database.config';
import { ICreateUserDto } from '../interfaces/user.interface';
import { DELETED_USER_NAME, deletedAccountEmail } from '../utils/deleted-account.utils';

// What the API may show about a user: never the password hash or the provider's user ID. The hash is
// read only to tell whether the account has a password (hasPassword), and it does not leave this file.
const publicSelect = {
  id: true, name: true, email: true, avatarUrl: true, provider: true, createdAt: true, passwordHash: true,
} as const;

const toPublic = <T extends { passwordHash: string | null }>({ passwordHash, ...user }: T) =>
  ({ ...user, hasPassword: passwordHash !== null });

export const userRepository = {
  findById: (id: string) =>
    prisma.user.findUnique({ where: { id } }),

  findPublicById: async (id: string) => {
    const user = await prisma.user.findUnique({ where: { id }, select: publicSelect });
    return user && toPublic(user);
  },

  findByEmail: (email: string) =>
    prisma.user.findUnique({ where: { email } }),

  /** The exact address first; otherwise the same one in other capitals (accounts from before addresses were lowercased). */
  findByEmailAnyCase: async (email: string) =>
    (await prisma.user.findUnique({ where: { email } }))
      ?? prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } }),

  create: (data: ICreateUserDto & { passwordHash: string }) =>
    prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
      },
    }),

  // Returns only the public fields, so the result can be sent back to the client as is.
  update: async (id: string, data: Partial<{ name: string; avatarUrl: string; emailVerified: boolean; passwordHash: string }>) =>
    toPublic(await prisma.user.update({ where: { id }, data, select: publicSelect })),

  // Registering again over an account that was never verified replaces its name and password: nothing
  // proves that the address belongs to whoever registered it first. Matches nothing (count 0) if the
  // account was verified in the meantime.
  replacePendingRegistration: (id: string, data: { name: string; passwordHash: string }) =>
    prisma.user.updateMany({
      where: { id, emailVerified: false },
      data:  { name: data.name, passwordHash: data.passwordHash },
    }),

  saveRefreshToken: (userId: string, token: string, expiresAt: Date) =>
    prisma.refreshToken.create({ data: { userId, token, expiresAt } }),

  /**
   * Swaps a refresh token for a new one, only if it is still stored and valid: deleting it and storing the
   * new one happen together, so two requests with the same token cannot both get a new one.
   */
  rotateRefreshToken: (token: string, userId: string, newToken: string, expiresAt: Date) =>
    prisma.$transaction(async (tx) => {
      const { count } = await tx.refreshToken.deleteMany({ where: { token, userId, expiresAt: { gt: new Date() } } });
      if (!count) return false;
      await tx.refreshToken.create({ data: { userId, token: newToken, expiresAt } });
      return true;
    }),

  // Only a non-empty string: with `token: undefined` (or an object such as { not: '' }) deleteMany would match
  // every stored token.
  deleteRefreshToken: async (token: unknown) =>
    typeof token === 'string' && token ? prisma.refreshToken.deleteMany({ where: { token } }) : { count: 0 },

  /**
   * Saves a password chosen with a reset link, only if the account still has the password the link was issued
   * for: a second use of the link, or a change made in between, leaves count at 0. Using the link proves access to
   * the inbox, so the address counts as verified.
   */
  resetPassword: (id: string, currentHash: string | null, passwordHash: string) =>
    prisma.user.updateMany({ where: { id, passwordHash: currentHash }, data: { passwordHash, emailVerified: true } }),

  deleteAllRefreshTokens: (userId: string) =>
    prisma.refreshToken.deleteMany({ where: { userId } }),

  /**
   * Deletes an account but keeps its row, anonymized, as the author of its tasks and comments: its memberships,
   * assignments, notifications, settings, reminders and sessions go, and so do the invitations still pending for its
   * address. While the user owns a project that is not deleted, changes nothing and answers the projects' names.
   * The user's memberships are locked first: an ownership handed to them at that moment either lands before, and is
   * seen here, or finds them gone.
   */
  deleteAccount: (id: string, email: string) =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM project_members WHERE user_id = ${id} FOR UPDATE`;
      const memberships = await tx.projectMember.findMany({
        where:  { userId: id },
        select: { projectId: true, role: true, project: { select: { name: true, archivedAt: true } } },
      });
      const owned = memberships.filter((m) => m.role === 'OWNER' && !m.project.archivedAt).map((m) => m.project.name);
      if (owned.length) return { owned, projectIds: [] as string[], assigned: [] as Array<{ projectId: string; taskId: string }> };

      const assigned = await tx.taskAssignee.findMany({
        where:  { userId: id },
        select: { taskId: true, task: { select: { projectId: true } } },
      });
      await tx.taskAssignee.deleteMany({ where: { userId: id } });
      await tx.projectMember.deleteMany({ where: { userId: id } });
      await tx.projectInvitation.updateMany({
        where: { email: { equals: email, mode: 'insensitive' }, status: 'PENDING' },
        data:  { status: 'DECLINED' },
      });
      await tx.notification.deleteMany({ where: { userId: id } });
      await tx.notificationPreference.deleteMany({ where: { userId: id } });
      await tx.taskReminder.deleteMany({ where: { userId: id } });
      await tx.emailVerification.deleteMany({ where: { userId: id } });
      await tx.refreshToken.deleteMany({ where: { userId: id } });
      await tx.user.update({
        where: { id },
        data:  {
          name: DELETED_USER_NAME, email: deletedAccountEmail(id), passwordHash: null, avatarUrl: null,
          provider: AuthProvider.LOCAL, providerId: null, emailVerified: false,
        },
      });

      return {
        owned,
        projectIds: memberships.map((m) => m.projectId),
        assigned:   assigned.map((a) => ({ projectId: a.task.projectId, taskId: a.taskId })),
      };
    }),

  findByProviderId: (provider: AuthProvider, providerId: string) =>
    prisma.user.findFirst({ where: { provider, providerId } }),

  createOAuth: (data: { email: string; name: string; avatarUrl: string | null; provider: AuthProvider; providerId: string }) =>
    prisma.user.create({
      data: {
        email:         data.email,
        name:          data.name,
        avatarUrl:     data.avatarUrl,
        provider:      data.provider,
        providerId:    data.providerId,
        emailVerified: true,
      },
    }),

  // For an account the owner of the address never confirmed: `dropPassword` clears its password and
  // `name` replaces the one chosen by whoever registered it.
  linkOAuthProvider: (
    id: string, provider: AuthProvider, providerId: string, avatarUrl: string | null,
    options: { dropPassword?: boolean; name?: string } = {},
  ) =>
    prisma.user.update({
      where: { id },
      data:  {
        provider, providerId, emailVerified: true,
        ...(avatarUrl && { avatarUrl }),
        ...(options.dropPassword && { passwordHash: null }),
        ...(options.name && { name: options.name }),
      },
    }),
};
