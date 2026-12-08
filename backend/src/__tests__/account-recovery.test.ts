import { authService } from '../services/auth.service';
import { userRepository } from '../repositories/user.repository';
import { verificationRepository } from '../repositories/verification.repository';
import { emailService } from '../services/email.service';
import { emailQueue } from '../services/email-queue.service';
import { hashPassword } from '../utils/hash.utils';
import { passwordResetMatches, readPasswordResetToken, signPasswordResetToken } from '../utils/jwt.utils';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/user.repository');
jest.mock('../repositories/verification.repository');
jest.mock('../services/email.service');
// Starts each email at once and keeps a failure to itself, as the queue does (its own tests cover the retries).
jest.mock('../services/email-queue.service', () => ({
  emailQueue: { add: jest.fn((_what: string, send: () => unknown) => { Promise.resolve(send()).catch(() => undefined); }) },
}));
jest.mock('../utils/hash.utils');
jest.mock('../utils/jwt.utils', () => ({
  signPasswordResetToken: jest.fn(() => 'reset-token'),
  readPasswordResetToken: jest.fn(),
  passwordResetMatches:   jest.fn(),
}));
jest.mock('../utils/logger.utils', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() } }));
jest.mock('../config/io.config', () => ({ getIo: () => null }));

const pending  = { id: 'user-1', name: 'Ana', email: 'ana@test.dev', passwordHash: 'hash-actual', emailVerified: false };
const verified = { ...pending, id: 'user-2', email: 'beto@test.dev', emailVerified: true };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000);

// Both forms answer the same whether or not the address has an account.
const RESENT = { message: expect.stringMatching(/^Si hay una cuenta pendiente de verificar con ese correo/) };
const SENT   = { message: expect.stringMatching(/^Si hay una cuenta con ese correo/) };
const INVALID_LINK = new AppError('El enlace para cambiar la contraseña no es válido o ya venció. Pide uno nuevo.', 400);

// ── Tests ──────────────────────────────────────────────────────────────
describe('authService.resendVerification', () => {
  beforeEach(() => {
    (verificationRepository.create as jest.Mock).mockResolvedValue({ token: 'enlace-nuevo' });
    (emailService.sendVerificationEmail as jest.Mock).mockResolvedValue(undefined);
  });

  it('sends a new link to an account that was never verified, and the links sent before stop working', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(pending);
    (verificationRepository.findLatestByUserId as jest.Mock).mockResolvedValue({ createdAt: minutesAgo(5) });

    await expect(authService.resendVerification('ana@test.dev')).resolves.toEqual(RESENT);

    expect(verificationRepository.deleteByUserId).toHaveBeenCalledWith('user-1');
    expect(emailQueue.add).toHaveBeenCalledWith('Verification', expect.any(Function));
    expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('ana@test.dev', 'Ana', 'enlace-nuevo');
  });

  it.each([
    ['an address without an account', null],
    ['an account that is already verified', verified],
  ])('answers the same and sends nothing for %s', async (_case, user) => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(user);

    await expect(authService.resendVerification('x@test.dev')).resolves.toEqual(RESENT);

    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('sends nothing when a link went to that address less than 2 minutes ago', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(pending);
    (verificationRepository.findLatestByUserId as jest.Mock).mockResolvedValue({ createdAt: minutesAgo(1) });

    await expect(authService.resendVerification('ana@test.dev')).resolves.toEqual(RESENT);

    expect(verificationRepository.deleteByUserId).not.toHaveBeenCalled();
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('answers the same when the email cannot be sent', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(pending);
    (verificationRepository.findLatestByUserId as jest.Mock).mockResolvedValue(null);
    (emailService.sendVerificationEmail as jest.Mock).mockRejectedValue(new Error('SMTP caído'));

    await expect(authService.resendVerification('ana@test.dev')).resolves.toEqual(RESENT);
  });
});

describe('authService.forgotPassword', () => {
  it('emails a link tied to the current password, at most once per account every 2 minutes', async () => {
    // An ID of its own: the 2-minute memory lasts across tests.
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue({ ...verified, id: 'user-forgot' });
    (emailService.sendPasswordResetEmail as jest.Mock).mockResolvedValue(undefined);

    await expect(authService.forgotPassword('beto@test.dev')).resolves.toEqual(SENT);
    await expect(authService.forgotPassword('beto@test.dev')).resolves.toEqual(SENT);

    expect(signPasswordResetToken).toHaveBeenCalledWith('user-forgot', 'hash-actual');
    expect(emailQueue.add).toHaveBeenCalledTimes(1);
    expect(emailQueue.add).toHaveBeenCalledWith('Password reset', expect.any(Function));
    expect(emailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith('beto@test.dev', 'Ana', 'reset-token');
  });

  it('answers the same and sends nothing for an address without an account', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue(null);

    await expect(authService.forgotPassword('nadie@test.dev')).resolves.toEqual(SENT);

    expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('answers the same when the email cannot be sent', async () => {
    (userRepository.findByEmailAnyCase as jest.Mock).mockResolvedValue({ ...verified, id: 'user-smtp' });
    (emailService.sendPasswordResetEmail as jest.Mock).mockRejectedValue(new Error('SMTP caído'));

    await expect(authService.forgotPassword('beto@test.dev')).resolves.toEqual(SENT);
  });
});

describe('authService.resetPassword', () => {
  beforeEach(() => {
    (readPasswordResetToken as jest.Mock).mockReturnValue({ userId: 'user-1', fingerprint: 'huella' });
    (userRepository.findById as jest.Mock).mockResolvedValue(pending);
    (passwordResetMatches as jest.Mock).mockReturnValue(true);
    (hashPassword as jest.Mock).mockResolvedValue('hash-nuevo');
    (userRepository.resetPassword as jest.Mock).mockResolvedValue({ count: 1 });
  });

  it('saves the new password over the one the link was issued for, and ends every session', async () => {
    await expect(authService.resetPassword('reset-token', 'NuevaClave1')).resolves.toEqual({ message: expect.any(String) });

    expect(passwordResetMatches).toHaveBeenCalledWith('huella', 'hash-actual');
    expect(userRepository.resetPassword).toHaveBeenCalledWith('user-1', 'hash-actual', 'hash-nuevo');
    expect(userRepository.deleteAllRefreshTokens).toHaveBeenCalledWith('user-1');
    expect(verificationRepository.deleteByUserId).toHaveBeenCalledWith('user-1');
  });

  it('refuses a token that is not a valid reset link', async () => {
    (readPasswordResetToken as jest.Mock).mockReturnValue(null);

    await expect(authService.resetPassword('otra-cosa', 'NuevaClave1')).rejects.toThrow(INVALID_LINK);
    expect(userRepository.resetPassword).not.toHaveBeenCalled();
  });

  it('refuses a link whose password already changed: it was used, or changed another way', async () => {
    (passwordResetMatches as jest.Mock).mockReturnValue(false);

    await expect(authService.resetPassword('reset-token', 'NuevaClave1')).rejects.toThrow(INVALID_LINK);
    expect(userRepository.resetPassword).not.toHaveBeenCalled();
  });

  it('refuses the second of two uses that raced, and changes nothing else', async () => {
    (userRepository.resetPassword as jest.Mock).mockResolvedValue({ count: 0 });

    await expect(authService.resetPassword('reset-token', 'NuevaClave1')).rejects.toThrow(INVALID_LINK);
    expect(userRepository.deleteAllRefreshTokens).not.toHaveBeenCalled();
  });
});
