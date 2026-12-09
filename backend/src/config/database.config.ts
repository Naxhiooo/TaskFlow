import { PrismaClient } from '@prisma/client';
import { env } from './env.config';

const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.node === 'development' ? ['query', 'warn', 'error'] : ['error'],
    // A transaction waits for a free connection as long as any other query does (pool_timeout, 10 s), not the 2 s
    // Prisma gives it by default: new tasks and moves into one column queue behind each other, and opening a
    // connection can take 2 s by itself (on Windows, `localhost` tries IPv6 first).
    transactionOptions: { maxWait: 10_000 },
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
