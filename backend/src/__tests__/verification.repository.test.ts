import { prisma } from '../config/database.config';
import { verificationRepository } from '../repositories/verification.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
// $transaction runs the callback with a mocked transaction client.
jest.mock('../config/database.config', () => {
  const tx = {
    emailVerification: { deleteMany: jest.fn() },
    user:              { updateMany: jest.fn() },
  };
  return { prisma: { $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)), __tx: tx } };
});

const tx = (prisma as unknown as { __tx: { emailVerification: { deleteMany: jest.Mock }; user: { updateMany: jest.Mock } } }).__tx;

// ── Tests ──────────────────────────────────────────────────────────────
describe('verificationRepository.activate', () => {
  it('verifies only if the link exists and the account still has the password that was checked', async () => {
    tx.emailVerification.deleteMany.mockResolvedValue({ count: 1 });
    tx.user.updateMany.mockResolvedValue({ count: 1 });

    await expect(verificationRepository.activate('user-1', 'token', 'hash-comprobado')).resolves.toBe(true);

    expect(tx.emailVerification.deleteMany).toHaveBeenCalledWith({ where: { token: 'token', userId: 'user-1' } });
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', emailVerified: false, passwordHash: 'hash-comprobado' },
      data:  { emailVerified: true },
    });
  });

  it('returns false when a registration made meanwhile changed the password', async () => {
    tx.emailVerification.deleteMany.mockResolvedValue({ count: 1 });
    tx.user.updateMany.mockResolvedValue({ count: 0 });

    await expect(verificationRepository.activate('user-1', 'token', 'hash-viejo')).resolves.toBe(false);
  });

  it('returns false when the link was already used or replaced', async () => {
    tx.emailVerification.deleteMany.mockResolvedValue({ count: 0 });
    tx.user.updateMany.mockResolvedValue({ count: 1 });

    await expect(verificationRepository.activate('user-1', 'token', 'hash')).resolves.toBe(false);
  });

  it('lets other database errors through', async () => {
    tx.emailVerification.deleteMany.mockRejectedValue(new Error('connection lost'));

    await expect(verificationRepository.activate('user-1', 'token', 'hash')).rejects.toThrow('connection lost');
  });
});
