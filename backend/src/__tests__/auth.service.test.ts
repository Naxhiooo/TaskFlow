import { authService, OAUTH_UNVERIFIED_EMAIL } from '../services/auth.service';
import { userRepository } from '../repositories/user.repository';
import { verificationRepository } from '../repositories/verification.repository';
import { emailService } from '../services/email.service';
import { emailQueue } from '../services/email-queue.service';
import { projectService } from '../services/project.service';
import { invitationRepository } from '../repositories/invitation.repository';
import { comparePassword, hashPassword, verifyPassword } from '../utils/hash.utils';
import { signAccessToken, signRefreshToken, verifyRefreshToken, sessionIdOf } from '../utils/jwt.utils';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/user.repository');
jest.mock('../repositories/verification.repository');
jest.mock('../services/email.service');
// Starts each email at once and keeps a failure to itself, as the queue does (its own tests cover the retries).
jest.mock('../services/email-queue.service', () => ({
  emailQueue: { add: jest.fn((_what: string, send: () => unknown) => { Promise.resolve(send()).catch(() => undefined); }) },
}));
jest.mock('../services/project.service');
jest.mock('../repositories/invitation.repository');
jest.mock('../utils/hash.utils');
jest.mock('../utils/jwt.utils', () => ({
  signAccessToken:  jest.fn(() => 'mock-access-token'),
  signRefreshToken: jest.fn(() => 'mock-refresh-token'),
  verifyRefreshToken: jest.fn(),
  sessionIdOf: jest.fn(),
}));

// Logging out closes the sockets of the session through Socket.IO.
const mockDisconnectSockets = jest.fn();
const mockInRoom = jest.fn((_room: string) => ({ disconnectSockets: mockDisconnectSockets }));
jest.mock('../config/io.config', () => ({ getIo: () => ({ in: (room: string) => mockInRoom(room) }) }));

const mockUser = {
  id: 'user-1',
  name: 'Alex Demo',
  email: 'demo@taskflow.dev',
  passwordHash: 'hashed-password',
  emailVerified: true,
  avatarUrl: null,
  provider: 'LOCAL',
  createdAt: new Date(),
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('authService.register', () => {
  beforeEach(() => jest.clearAllMocks());

  // Each case uses its own account: the notices sent are counted per account for the whole file.
  const verified = (id: string, changes: Partial<typeof mockUser> = {}) => {
    const user = { ...mockUser, id, ...changes };
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(user);
    return user;
  };

  it('answers like a new registration for an address with an account, and emails its owner how to sign in', async () => {
    const user = verified('user-existing');

    const result = await authService.register({ name: 'Test', email: user.email, password: 'Propia1234' });

    expect(result.message).toMatch(/verificación/i);
    // As costly as a real registration.
    expect(hashPassword).toHaveBeenCalledWith('Propia1234');
    expect(emailQueue.add).toHaveBeenCalledWith('Account exists notice', expect.any(Function));
    expect(emailService.sendAccountExistsEmail).toHaveBeenCalledWith(user.email, user.name, { signsInWith: 'password', invitationToken: undefined });
    expect(userRepository.create).not.toHaveBeenCalled();
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('tells the owner of an account without a password to sign in with its provider', async () => {
    const user = verified('user-social', { passwordHash: null as unknown as string, provider: 'GITHUB' });

    await authService.register({ name: 'Test', email: user.email, password: 'Propia1234' });

    expect(emailService.sendAccountExistsEmail).toHaveBeenCalledWith(user.email, user.name, { signsInWith: 'GITHUB', invitationToken: undefined });
  });

  it('adds an open invitation to that address, so its owner can accept it after signing in', async () => {
    const user = verified('user-invited');
    (invitationRepository.findByToken as jest.Mock).mockResolvedValue({
      token: 'inv-token', email: user.email, status: 'PENDING', expiresAt: new Date(Date.now() + 60_000),
    });

    await authService.register({ name: 'Test', email: user.email, password: 'Propia1234', invitationToken: 'inv-token' });

    expect(emailService.sendAccountExistsEmail).toHaveBeenCalledWith(user.email, user.name, { signsInWith: 'password', invitationToken: 'inv-token' });
  });

  it('asks to wait, as for registering again too soon, instead of emailing the owner twice in a row', async () => {
    const user = verified('user-twice');

    await authService.register({ name: 'Test', email: user.email, password: 'Propia1234' });
    await expect(authService.register({ name: 'Test', email: user.email, password: 'Propia1234' }))
      .rejects.toMatchObject({ statusCode: 429 });

    expect(emailService.sendAccountExistsEmail).toHaveBeenCalledTimes(1);
  });

  it('creates user, sends verification email, and returns success message', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(null);
    (hashPassword as jest.Mock).mockResolvedValue('hashed-password');
    (userRepository.create as jest.Mock).mockResolvedValue(mockUser);
    (verificationRepository.create as jest.Mock).mockResolvedValue({ token: 'verify-token' });
    (emailService.sendVerificationEmail as jest.Mock).mockResolvedValue(undefined);

    const result = await authService.register({ name: 'Alex Demo', email: 'demo@taskflow.dev', password: 'Demo1234!' });

    expect(userRepository.create).toHaveBeenCalledTimes(1);
    expect(emailQueue.add).toHaveBeenCalledWith('Verification', expect.any(Function));
    expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('demo@taskflow.dev', 'Alex Demo', 'verify-token', undefined);
    expect(result.message).toMatch(/verificación/i);
  });

  it('answers without waiting for the verification email, nor failing with it', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(null);
    (userRepository.create as jest.Mock).mockResolvedValue(mockUser);
    (verificationRepository.create as jest.Mock).mockResolvedValue({ token: 'verify-token' });
    const register = () => authService.register({ name: 'Alex Demo', email: 'demo@taskflow.dev', password: 'Demo1234!' });

    // An SMTP server that never answers…
    (emailService.sendVerificationEmail as jest.Mock).mockReturnValueOnce(new Promise(() => undefined));
    await expect(register()).resolves.toEqual({ message: expect.stringMatching(/verificación/i) });
    // …and one that refuses the email.
    (emailService.sendVerificationEmail as jest.Mock).mockRejectedValueOnce(new Error('SMTP caído'));
    await expect(register()).resolves.toEqual({ message: expect.stringMatching(/verificación/i) });
  });
});

describe('authService.register — through an invitation', () => {
  const invitation = { token: 'inv-token', email: 'nueva@test.dev', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000) };

  beforeEach(() => {
    jest.clearAllMocks();
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(null);
    (hashPassword as jest.Mock).mockResolvedValue('hashed-password');
    (userRepository.create as jest.Mock).mockResolvedValue({ ...mockUser, email: invitation.email });
    (verificationRepository.create as jest.Mock).mockResolvedValue({ token: 'verify-token' });
  });

  it('puts an invitation to the same address in the verification link', async () => {
    (invitationRepository.findByToken as jest.Mock).mockResolvedValue(invitation);

    await authService.register({ name: 'Nueva', email: invitation.email, password: 'Propia1234', invitationToken: 'inv-token' });

    expect(emailService.sendVerificationEmail).toHaveBeenCalledWith(invitation.email, 'Nueva', 'verify-token', 'inv-token');
  });

  it.each([
    ['for another address', { ...invitation, email: 'otra@test.dev' }],
    ['already used', { ...invitation, status: 'ACCEPTED' }],
    ['expired', { ...invitation, expiresAt: new Date(Date.now() - 1000) }],
    ['unknown', null],
  ])('registers as usual, without saying so, with an invitation %s', async (_case, found) => {
    (invitationRepository.findByToken as jest.Mock).mockResolvedValue(found);

    const result = await authService.register({ name: 'Nueva', email: invitation.email, password: 'Propia1234', invitationToken: 'inv-token' });

    expect(emailService.sendVerificationEmail).toHaveBeenCalledWith(invitation.email, 'Nueva', 'verify-token', undefined);
    expect(result.message).toMatch(/verificación/i);
  });
});

describe('authService.login', () => {
  beforeEach(() => jest.clearAllMocks());

  // The answer to a wrong password: every case below that does not prove the password gets exactly this one.
  const wrongPassword = async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(mockUser);
    (verifyPassword as jest.Mock).mockResolvedValue(false);
    return authService.login({ email: mockUser.email, password: 'wrong' }).catch((err: AppError) => err);
  };

  it('answers 401 if the password does not match', async () => {
    const err = await wrongPassword();

    expect(err).toMatchObject({ statusCode: 401, message: expect.stringMatching(/contraseña incorrectos/) });
    expect(verifyPassword).toHaveBeenCalledWith('wrong', 'hashed-password');
  });

  it('answers as for a wrong password when there is no account, after checking the password all the same', async () => {
    const expected = await wrongPassword();
    jest.clearAllMocks();
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(null);
    (verifyPassword as jest.Mock).mockResolvedValue(false);

    await expect(authService.login({ email: 'nobody@x.com', password: '123' })).rejects.toEqual(expected);
    expect(verifyPassword).toHaveBeenCalledWith('123', undefined);
  });

  it('answers as for a wrong password when the account signs in with Google or GitHub', async () => {
    const expected = await wrongPassword();
    jest.clearAllMocks();
    (userRepository.findByEmail as jest.Mock).mockResolvedValue({ ...mockUser, passwordHash: null, provider: 'GOOGLE' });
    (verifyPassword as jest.Mock).mockResolvedValue(false);

    await expect(authService.login({ email: mockUser.email, password: '123' })).rejects.toEqual(expected);
    expect(verifyPassword).toHaveBeenCalledWith('123', null);
  });

  it('says the account is unverified only to who knows its password', async () => {
    const expected = await wrongPassword();
    (userRepository.findByEmail as jest.Mock).mockResolvedValue({ ...mockUser, emailVerified: false });

    (verifyPassword as jest.Mock).mockResolvedValue(false);
    await expect(authService.login({ email: mockUser.email, password: 'wrong' })).rejects.toEqual(expected);

    (verifyPassword as jest.Mock).mockResolvedValue(true);
    await expect(authService.login({ email: mockUser.email, password: 'Demo1234!' }))
      .rejects.toThrow(new AppError('Debes verificar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.', 403));
    expect(userRepository.saveRefreshToken).not.toHaveBeenCalled();
  });

  it('returns user and tokens on success', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(mockUser);
    (verifyPassword as jest.Mock).mockResolvedValue(true);
    (userRepository.saveRefreshToken as jest.Mock).mockResolvedValue(undefined);

    const result = await authService.login({ email: mockUser.email, password: 'Demo1234!' });

    expect(result.user.email).toBe(mockUser.email);
    expect(result.user.provider).toBe('LOCAL');
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.user.hasPassword).toBe(true);
    expect(result.tokens.accessToken).toBe('mock-access-token');
    expect(result.tokens.refreshToken).toBe('mock-refresh-token');
    expect(userRepository.saveRefreshToken).toHaveBeenCalledTimes(1);
  });

  it('starts a new session: both tokens carry the same new session id', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(mockUser);
    (verifyPassword as jest.Mock).mockResolvedValue(true);

    await authService.login({ email: mockUser.email, password: 'Demo1234!' });

    const sid = (signAccessToken as jest.Mock).mock.calls[0][0].sid;
    expect(sid).toEqual(expect.any(String));
    expect(signRefreshToken).toHaveBeenCalledWith(expect.objectContaining({ sid }));
  });
});

describe('authService.refresh', () => {
  beforeEach(() => jest.clearAllMocks());

  const payload = { sub: 'user-1', email: 'demo@taskflow.dev', sid: 'session-1' };

  it('swaps the refresh token for a new pair of the same session', async () => {
    (verifyRefreshToken as jest.Mock).mockReturnValueOnce(payload);
    (userRepository.rotateRefreshToken as jest.Mock).mockResolvedValue(true);

    const tokens = await authService.refresh('old-refresh-token');

    expect(tokens).toEqual({ accessToken: 'mock-access-token', refreshToken: 'mock-refresh-token' });
    expect(signAccessToken).toHaveBeenCalledWith(payload);
    expect(userRepository.rotateRefreshToken)
      .toHaveBeenCalledWith('old-refresh-token', 'user-1', 'mock-refresh-token', expect.any(Date));
  });

  it('answers 401 to a refresh token already used (another tab renewed with it first)', async () => {
    (verifyRefreshToken as jest.Mock).mockReturnValueOnce(payload);
    (userRepository.rotateRefreshToken as jest.Mock).mockResolvedValue(false);

    await expect(authService.refresh('used-token')).rejects.toMatchObject({ statusCode: 401 });
  });

  it('answers 401 to a token that is not ours, without touching the stored tokens', async () => {
    (verifyRefreshToken as jest.Mock).mockImplementationOnce(() => { throw new Error('invalid signature'); });

    await expect(authService.refresh('forged')).rejects.toMatchObject({ statusCode: 401 });
    expect(userRepository.rotateRefreshToken).not.toHaveBeenCalled();
  });
});

describe('authService.logout', () => {
  beforeEach(() => jest.clearAllMocks());

  it('drops the refresh token and closes the sockets of that session only', async () => {
    (userRepository.deleteRefreshToken as jest.Mock).mockResolvedValue({ count: 1 });
    (sessionIdOf as jest.Mock).mockReturnValue('session-1');

    await authService.logout('refresh-token');

    expect(userRepository.deleteRefreshToken).toHaveBeenCalledWith('refresh-token');
    expect(mockInRoom).toHaveBeenCalledWith('session:session-1');
    expect(mockDisconnectSockets).toHaveBeenCalledWith(true);
  });

  it('closes nothing for a token that was not stored', async () => {
    (userRepository.deleteRefreshToken as jest.Mock).mockResolvedValue({ count: 0 });
    (sessionIdOf as jest.Mock).mockReturnValue('session-1');

    await authService.logout('unknown-token');

    expect(mockInRoom).not.toHaveBeenCalled();
  });
});

describe('authService.register — accounts that were never verified', () => {
  // Someone registered this address first and chose its password; the owner of the inbox never confirmed.
  const pending = { ...mockUser, id: 'user-9', name: 'Quien registró primero', passwordHash: 'hash-del-primero', emailVerified: false };

  beforeEach(() => {
    jest.clearAllMocks();
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(pending);
    (hashPassword as jest.Mock).mockResolvedValue('hash-nuevo');
    (verificationRepository.create as jest.Mock).mockResolvedValue({ token: 'nuevo-token' });
    (emailService.sendVerificationEmail as jest.Mock).mockResolvedValue(undefined);
  });

  it('asks to wait when a link was sent to that address a moment ago, and sends nothing', async () => {
    (verificationRepository.findLatestByUserId as jest.Mock).mockResolvedValue({ createdAt: new Date() });

    await expect(authService.register({ name: 'Otra vez', email: pending.email, password: 'Propia1234' }))
      .rejects.toMatchObject({ statusCode: 429 });
    expect(userRepository.replacePendingRegistration).not.toHaveBeenCalled();
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('replaces the name and password of the pending account and voids the earlier links', async () => {
    (verificationRepository.findLatestByUserId as jest.Mock).mockResolvedValue({ createdAt: new Date(Date.now() - 3 * 60_000) });
    (userRepository.replacePendingRegistration as jest.Mock).mockResolvedValue({ count: 1 });

    await authService.register({ name: 'Dueña real', email: pending.email, password: 'Propia1234' });

    expect(userRepository.replacePendingRegistration).toHaveBeenCalledWith('user-9', { name: 'Dueña real', passwordHash: 'hash-nuevo' });
    expect(userRepository.create).not.toHaveBeenCalled();
    expect(verificationRepository.deleteByUserId).toHaveBeenCalledWith('user-9');
    expect(verificationRepository.create).toHaveBeenCalledWith('user-9');
    expect(emailService.sendVerificationEmail).toHaveBeenCalledWith(pending.email, 'Dueña real', 'nuevo-token', undefined);
  });

  it('answers as usual, and sends nothing, if the account was verified in the meantime', async () => {
    (userRepository.replacePendingRegistration as jest.Mock).mockResolvedValue({ count: 0 });

    const result = await authService.register({ name: 'X', email: pending.email, password: 'Propia1234' });

    expect(result.message).toMatch(/verificación/i);
    expect(verificationRepository.create).not.toHaveBeenCalled();
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });
});

describe('authService.verifyEmail', () => {
  const record = {
    userId: 'user-9',
    expiresAt: new Date(Date.now() + 60_000),
    user: { ...mockUser, id: 'user-9', emailVerified: false },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (verificationRepository.findByToken as jest.Mock).mockResolvedValue(record);
    (verificationRepository.activate as jest.Mock).mockResolvedValue(true);
    (userRepository.findPublicById as jest.Mock).mockResolvedValue({
      id: 'user-9', name: 'Alex Demo', email: mockUser.email, avatarUrl: null, provider: 'LOCAL', createdAt: new Date(),
    });
    (userRepository.saveRefreshToken as jest.Mock).mockResolvedValue(undefined);
  });

  it('needs the password chosen at registration, not just the link', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(false);

    await expect(authService.verifyEmail('token', 'otra-clave'))
      .rejects.toThrow(new AppError('La contraseña no coincide con la de este registro.', 400));
    expect(comparePassword).toHaveBeenCalledWith('otra-clave', 'hashed-password');
    expect(verificationRepository.activate).not.toHaveBeenCalled();
  });

  it('verifies the account and signs in with the right password', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(true);

    const result = await authService.verifyEmail('token', 'Demo1234!');

    // Only if the link and the checked password are still the account's (compare-and-set).
    expect(verificationRepository.activate).toHaveBeenCalledWith('user-9', 'token', 'hashed-password');
    expect(result.user.provider).toBe('LOCAL');
    expect(result.tokens.accessToken).toBe('mock-access-token');
  });

  it('does not sign in when a registration replaced the password while it was being checked', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(true);
    (verificationRepository.activate as jest.Mock).mockResolvedValue(false);

    await expect(authService.verifyEmail('token', 'Demo1234!')).rejects.toMatchObject({ statusCode: 400 });
    expect(userRepository.saveRefreshToken).not.toHaveBeenCalled();
  });

  it('rejects an expired link before looking at the password', async () => {
    (verificationRepository.findByToken as jest.Mock).mockResolvedValue({ ...record, expiresAt: new Date(Date.now() - 1000) });

    await expect(authService.verifyEmail('token', 'Demo1234!')).rejects.toThrow(AppError);
    expect(comparePassword).not.toHaveBeenCalled();
  });

  it('joins the project of the invitation it came with, and shows the other invitations as notifications', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(true);
    (projectService.acceptInvitation as jest.Mock).mockResolvedValue({ projectId: 'proj-1' });

    const result = await authService.verifyEmail('token', 'Demo1234!', 'inv-token');

    expect(projectService.acceptInvitation).toHaveBeenCalledWith('inv-token', 'user-9');
    expect(projectService.notifyPendingInvitations).toHaveBeenCalledWith('user-9', mockUser.email);
    expect((projectService.acceptInvitation as jest.Mock).mock.invocationCallOrder[0])
      .toBeLessThan((projectService.notifyPendingInvitations as jest.Mock).mock.invocationCallOrder[0]);
    expect(result.projectId).toBe('proj-1');
  });

  it('activates the account even when that invitation can no longer be accepted', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(true);
    (projectService.acceptInvitation as jest.Mock).mockRejectedValue(new AppError('La invitación ha expirado.', 400));

    const result = await authService.verifyEmail('token', 'Demo1234!', 'inv-token');

    expect(result.tokens.accessToken).toBe('mock-access-token');
    expect(result).not.toHaveProperty('projectId');
  });

  it('accepts nothing without an invitation, and checks for waiting ones', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(true);

    await authService.verifyEmail('token', 'Demo1234!');

    expect(projectService.acceptInvitation).not.toHaveBeenCalled();
    expect(projectService.notifyPendingInvitations).toHaveBeenCalledWith('user-9', mockUser.email);
  });
});

describe('authService.oauthLogin', () => {
  const google = {
    provider: 'GOOGLE' as const, providerId: 'g-123', email: mockUser.email, emailVerified: true, name: 'Alex', avatarUrl: null,
  };
  const linked = { ...mockUser, provider: 'GOOGLE' };

  beforeEach(() => {
    jest.clearAllMocks();
    (userRepository.findByProviderId as jest.Mock).mockResolvedValue(null);
    (userRepository.linkOAuthProvider as jest.Mock).mockResolvedValue(linked);
    (userRepository.createOAuth as jest.Mock).mockResolvedValue(linked);
    (userRepository.saveRefreshToken as jest.Mock).mockResolvedValue(undefined);
  });

  it('refuses to link or create an account through an address the provider has not verified', async () => {
    await expect(authService.oauthLogin({ ...google, emailVerified: false }))
      .rejects.toThrow(new AppError(OAUTH_UNVERIFIED_EMAIL, 403));
    expect(userRepository.findByEmailAnyCase).not.toHaveBeenCalled();
    expect(userRepository.linkOAuthProvider).not.toHaveBeenCalled();
    expect(userRepository.createOAuth).not.toHaveBeenCalled();
  });

  it('still signs in an account already linked to this provider, without ending its other sessions', async () => {
    (userRepository.findByProviderId as jest.Mock).mockResolvedValue(linked);

    const result = await authService.oauthLogin({ ...google, emailVerified: false });

    expect(result.user.id).toBe(linked.id);
    expect(userRepository.deleteAllRefreshTokens).not.toHaveBeenCalled();
  });

  it('drops the password and name of an unverified local account it adopts, and its pending links', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue({ ...mockUser, emailVerified: false });

    await authService.oauthLogin(google);

    expect(userRepository.linkOAuthProvider)
      .toHaveBeenCalledWith(mockUser.id, 'GOOGLE', 'g-123', null, { dropPassword: true, name: 'Alex' });
    expect(verificationRepository.deleteByUserId).toHaveBeenCalledWith(mockUser.id);
  });

  it('keeps the password of a verified local account it links, but ends its other sessions', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(mockUser);

    await authService.oauthLogin(google);

    expect(userRepository.linkOAuthProvider).toHaveBeenCalledWith(mockUser.id, 'GOOGLE', 'g-123', null, {});
    expect(userRepository.deleteAllRefreshTokens).toHaveBeenCalledWith(mockUser.id);
    expect(verificationRepository.deleteByUserId).not.toHaveBeenCalled();
  });

  it('keeps the avatar the user chose when linking: the provider avatar is only a default', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue({ ...mockUser, avatarUrl: 'http://localhost:3000/uploads/avatars/mio.png' });

    await authService.oauthLogin({ ...google, avatarUrl: 'https://avatars.example/gh.png' });

    expect(userRepository.linkOAuthProvider).toHaveBeenCalledWith(mockUser.id, 'GOOGLE', 'g-123', null, {});
  });

  it('creates an account when no one has that address', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(null);

    await authService.oauthLogin(google);

    expect(userRepository.createOAuth).toHaveBeenCalled();
  });

  it('shows the invitations waiting for the address of a new account, or of one it just verified', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(null);
    await authService.oauthLogin(google);
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue({ ...mockUser, emailVerified: false });
    await authService.oauthLogin(google);

    expect(projectService.notifyPendingInvitations).toHaveBeenCalledTimes(2);
    expect(projectService.notifyPendingInvitations).toHaveBeenCalledWith(linked.id, linked.email);
  });

  it('does not look for invitations when an account that already worked signs in', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(mockUser);
    await authService.oauthLogin(google);
    (userRepository.findByProviderId as jest.Mock).mockResolvedValue(linked);
    await authService.oauthLogin(google);

    expect(projectService.notifyPendingInvitations).not.toHaveBeenCalled();
  });
});

describe('authService.getMe', () => {
  it('returns only the public fields', async () => {
    const publicUser = { id: 'user-1', name: 'Alex', email: mockUser.email, avatarUrl: null, provider: 'LOCAL', createdAt: new Date() };
    (userRepository.findPublicById as jest.Mock).mockResolvedValue(publicUser);

    await expect(authService.getMe('user-1')).resolves.toEqual(publicUser);
    expect(userRepository.findById).not.toHaveBeenCalled();
  });
});
