import { PrismaClient } from '@prisma/client';
import { env } from './env.config';

const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.node === 'development' ? ['query', 'warn', 'error'] : ['error'],
  });

if (env.node !== 'production') {
  globalForPrisma.prisma = prisma;
}

export const connectPostgres = async (): Promise<void> => {
  await prisma.$connect();
};

export const disconnectPostgres = async (): Promise<void> => {
  await prisma.$disconnect();
};
