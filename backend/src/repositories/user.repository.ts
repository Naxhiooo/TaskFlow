import { AuthProvider } from '@prisma/client';
import { prisma } from '../config/database.config';
import { ICreateUserDto } from '../interfaces/user.interface';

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
