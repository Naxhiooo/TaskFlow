import { authService } from '../services/auth.service';
import { userRepository } from '../repositories/user.repository';
import { verificationRepository } from '../repositories/verification.repository';
import { emailService } from '../services/email.service';
import { comparePassword, hashPassword } from '../utils/hash.utils';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/user.repository');
jest.mock('../repositories/verification.repository');
jest.mock('../services/email.service');
jest.mock('../utils/hash.utils');
jest.mock('../utils/jwt.utils', () => ({
  signAccessToken:  jest.fn(() => 'mock-access-token'),
  signRefreshToken: jest.fn(() => 'mock-refresh-token'),
  verifyRefreshToken: jest.fn(),
}));

const mockUser = {
  id: 'user-1',
  name: 'Alex Demo',
  email: 'demo@taskflow.dev',
  passwordHash: 'hashed-password',
  emailVerified: true,
  avatarUrl: null,
  createdAt: new Date(),
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('authService.register', () => {
  beforeEach(() => jest.clearAllMocks());

  it('throws 409 if email already exists', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(mockUser);

    await expect(authService.register({ name: 'Test', email: 'demo@taskflow.dev', password: '123456' }))
      .rejects.toThrow(new AppError('Email already in use', 409));
  });

  it('creates user, sends verification email, and returns success message', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(null);
    (hashPassword as jest.Mock).mockResolvedValue('hashed-password');
    (userRepository.create as jest.Mock).mockResolvedValue(mockUser);
    (verificationRepository.create as jest.Mock).mockResolvedValue({ token: 'verify-token' });
    (emailService.sendVerificationEmail as jest.Mock).mockResolvedValue(undefined);

    const result = await authService.register({ name: 'Alex Demo', email: 'demo@taskflow.dev', password: 'Demo1234!' });

    expect(userRepository.create).toHaveBeenCalledTimes(1);
    expect(emailService.sendVerificationEmail).toHaveBeenCalledWith('demo@taskflow.dev', 'Alex Demo', 'verify-token');
    expect(result.message).toMatch(/verificación/i);
  });
});

describe('authService.login', () => {
  beforeEach(() => jest.clearAllMocks());

  it('throws 401 if user not found', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(null);

    await expect(authService.login({ email: 'nobody@x.com', password: '123' }))
      .rejects.toThrow(new AppError('Invalid credentials', 401));
  });

  it('throws 401 if user has no password (OAuth account)', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue({ ...mockUser, passwordHash: null });

    await expect(authService.login({ email: mockUser.email, password: '123' }))
      .rejects.toThrow(AppError);
  });

  it('throws 403 if email not verified', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue({ ...mockUser, emailVerified: false });

    await expect(authService.login({ email: mockUser.email, password: 'Demo1234!' }))
      .rejects.toThrow(new AppError('Debes verificar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.', 403));
  });

  it('throws 401 if password does not match', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(mockUser);
    (comparePassword as jest.Mock).mockResolvedValue(false);

    await expect(authService.login({ email: mockUser.email, password: 'wrong' }))
      .rejects.toThrow(new AppError('Invalid credentials', 401));
  });

  it('returns user and tokens on success', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(mockUser);
    (comparePassword as jest.Mock).mockResolvedValue(true);
    (userRepository.saveRefreshToken as jest.Mock).mockResolvedValue(undefined);

    const result = await authService.login({ email: mockUser.email, password: 'Demo1234!' });

    expect(result.user.email).toBe(mockUser.email);
    expect(result.tokens.accessToken).toBe('mock-access-token');
    expect(result.tokens.refreshToken).toBe('mock-refresh-token');
    expect(userRepository.saveRefreshToken).toHaveBeenCalledTimes(1);
  });
});
