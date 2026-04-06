import { AuthProvider } from '@prisma/client';
import { prisma } from '../config/database.config';
import { ICreateUserDto } from '../interfaces/user.interface';

export const userRepository = {
  findById: (id: string) =>
    prisma.user.findUnique({ where: { id } }),

  findByEmail: (email: string) =>
    prisma.user.findUnique({ where: { email } }),

  create: (data: ICreateUserDto & { passwordHash: string }) =>
    prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
      },
    }),

  update: (id: string, data: Partial<{ name: string; avatarUrl: string; emailVerified: boolean }>) =>
    prisma.user.update({ where: { id }, data }),

  saveRefreshToken: (userId: string, token: string, expiresAt: Date) =>
    prisma.refreshToken.create({ data: { userId, token, expiresAt } }),

  findRefreshToken: (token: string) =>
    prisma.refreshToken.findUnique({ where: { token } }),

  deleteRefreshToken: (token: string) =>
    prisma.refreshToken.delete({ where: { token } }),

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

  linkOAuthProvider: (id: string, provider: AuthProvider, providerId: string, avatarUrl: string | null) =>
    prisma.user.update({
      where: { id },
      data:  { provider, providerId, emailVerified: true, ...(avatarUrl && { avatarUrl }) },
    }),
};
