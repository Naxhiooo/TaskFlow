import { prisma } from '../config/database.config';
import { userRepository } from '../repositories/user.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/database.config', () => ({
  prisma: { user: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() } },
}));

const argsOf = (fn: unknown) => (fn as jest.Mock).mock.calls[0][0];

// ── Tests ──────────────────────────────────────────────────────────────
describe('userRepository — what may leave the API', () => {
  it('findPublicById never selects the password hash or the provider ID', async () => {
    await userRepository.findPublicById('user-1');

    const { select } = argsOf(prisma.user.findUnique);
    expect(select).toEqual(expect.objectContaining({ id: true, name: true, email: true, provider: true }));
    expect(select).not.toHaveProperty('passwordHash');
    expect(select).not.toHaveProperty('providerId');
  });

  it('update returns the same public fields', async () => {
    await userRepository.update('user-1', { name: 'Alex' });

    const { select } = argsOf(prisma.user.update);
    expect(select).not.toHaveProperty('passwordHash');
    expect(select).not.toHaveProperty('providerId');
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
