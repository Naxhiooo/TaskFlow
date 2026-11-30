import { prisma } from '../config/database.config';
import { userRepository } from '../repositories/user.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/database.config', () => ({
  prisma: { user: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() } },
}));

const argsOf = (fn: unknown) => (fn as jest.Mock).mock.calls[0][0];

// ── Tests ──────────────────────────────────────────────────────────────
describe('userRepository — what may leave the API', () => {
  it('findPublicById never returns the password hash or the provider ID, only whether there is a password', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'user-1', name: 'Alex', email: 'a@test.dev', passwordHash: 'hash' });

    const user = await userRepository.findPublicById('user-1');

    const { select } = argsOf(prisma.user.findUnique);
    expect(select).toEqual(expect.objectContaining({ id: true, name: true, email: true, provider: true }));
    expect(select).not.toHaveProperty('providerId');
    expect(user).not.toHaveProperty('passwordHash');
    expect(user).toEqual(expect.objectContaining({ id: 'user-1', hasPassword: true }));
  });

  it('update returns the same public fields', async () => {
    (prisma.user.update as jest.Mock).mockResolvedValue({ id: 'user-1', name: 'Alex', passwordHash: null });

    const user = await userRepository.update('user-1', { name: 'Alex' });

    expect(argsOf(prisma.user.update).select).not.toHaveProperty('providerId');
    expect(user).not.toHaveProperty('passwordHash');
    expect(user).toEqual(expect.objectContaining({ hasPassword: false }));
  });
});

describe('userRepository.findByEmailAnyCase', () => {
  it('prefers the exact address', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'exact' });

    await expect(userRepository.findByEmailAnyCase('ana@test.dev')).resolves.toEqual({ id: 'exact' });
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('otherwise finds the same address in other capitals (accounts from before addresses were lowercased)', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.user.findFirst as jest.Mock).mockResolvedValue({ id: 'old' });

    await expect(userRepository.findByEmailAnyCase('ana@test.dev')).resolves.toEqual({ id: 'old' });
    expect(argsOf(prisma.user.findFirst).where).toEqual({ email: { equals: 'ana@test.dev', mode: 'insensitive' } });
  });
});

describe('userRepository — accounts nobody has verified', () => {
  it('only replaces the name and password of an account that is still unverified', async () => {
    await userRepository.replacePendingRegistration('user-1', { name: 'Dueña', passwordHash: 'hash' });

    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', emailVerified: false },
      data:  { name: 'Dueña', passwordHash: 'hash' },
    });
  });

  it('linking an OAuth identity to such an account drops its password and name', async () => {
    await userRepository.linkOAuthProvider('user-1', 'GOOGLE', 'g-1', null, { dropPassword: true, name: 'Dueña' });

    expect(argsOf(prisma.user.update).data).toEqual(expect.objectContaining({
      provider: 'GOOGLE', providerId: 'g-1', emailVerified: true, passwordHash: null, name: 'Dueña',
    }));
  });

  it('linking a verified account keeps its password and name', async () => {
    await userRepository.linkOAuthProvider('user-1', 'GITHUB', 'gh-1', null);

    const { data } = argsOf(prisma.user.update);
    expect(data).not.toHaveProperty('passwordHash');
    expect(data).not.toHaveProperty('name');
  });
});
