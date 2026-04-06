import { userRepository } from '../repositories/user.repository';
import { verificationRepository } from '../repositories/verification.repository';
import { emailService } from './email.service';
import { hashPassword, comparePassword } from '../utils/hash.utils';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt.utils';
import { AppError } from '../middlewares/error.middleware';
import { ICreateUserDto } from '../interfaces/user.interface';
import { ILoginDto, IAuthResponse, IAuthTokens } from '../interfaces/auth.interface';

const ACCESS_EXPIRES_DAYS = 7;

const buildTokens = (userId: string, email: string): IAuthTokens => ({
  accessToken:  signAccessToken({ sub: userId, email }),
  refreshToken: signRefreshToken({ sub: userId, email }),
});

const getRefreshExpiry = (): Date => {
  const date = new Date();
  date.setDate(date.getDate() + ACCESS_EXPIRES_DAYS);
  return date;
};

export const authService = {
  register: async (dto: ICreateUserDto): Promise<{ message: string }> => {
    const existing = await userRepository.findByEmail(dto.email);
    if (existing) throw new AppError('Email already in use', 409);

    const passwordHash = await hashPassword(dto.password);
    const user = await userRepository.create({ ...dto, passwordHash });

    const verification = await verificationRepository.create(user.id);
    await emailService.sendVerificationEmail(user.email, user.name, verification.token);

    return { message: 'Te enviamos un correo de verificación. Revisa tu bandeja de entrada.' };
  },

  login: async (dto: ILoginDto): Promise<IAuthResponse> => {
    const user = await userRepository.findByEmail(dto.email);
    if (!user) throw new AppError('Invalid credentials', 401);

    if (!user.passwordHash) throw new AppError('Esta cuenta usa inicio de sesión social. Entra con Google o GitHub.', 401);

    if (!user.emailVerified) throw new AppError('Debes verificar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.', 403);

    const valid = await comparePassword(dto.password, user.passwordHash);
    if (!valid) throw new AppError('Invalid credentials', 401);

    const tokens = buildTokens(user.id, user.email);
    await userRepository.saveRefreshToken(user.id, tokens.refreshToken, getRefreshExpiry());

    return {
      user: { id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, createdAt: user.createdAt },
      tokens,
    };
  },

  refresh: async (refreshToken: string): Promise<IAuthTokens> => {
    const stored = await userRepository.findRefreshToken(refreshToken);
    if (!stored || stored.expiresAt < new Date()) {
      throw new AppError('Invalid or expired refresh token', 401);
    }

    const payload = verifyRefreshToken(refreshToken);
    const tokens = buildTokens(payload.sub, payload.email);

    await userRepository.deleteRefreshToken(refreshToken);
    await userRepository.saveRefreshToken(payload.sub, tokens.refreshToken, getRefreshExpiry());

    return tokens;
  },

  logout: async (refreshToken: string): Promise<void> => {
    await userRepository.deleteRefreshToken(refreshToken).catch(() => {});
  },

  verifyEmail: async (token: string): Promise<IAuthResponse> => {
    const record = await verificationRepository.findByToken(token);
    if (!record) throw new AppError('El enlace de verificación no es válido.', 400);
    if (record.expiresAt < new Date()) throw new AppError('El enlace de verificación ha expirado. Regístrate de nuevo.', 400);

    const user = await userRepository.update(record.userId, { emailVerified: true });
    await verificationRepository.deleteByUserId(record.userId);

    const tokens = buildTokens(user.id, user.email);
    await userRepository.saveRefreshToken(user.id, tokens.refreshToken, getRefreshExpiry());

    return {
      user: { id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, createdAt: user.createdAt },
      tokens,
    };
  },

  getMe: async (userId: string) => {
    const user = await userRepository.findById(userId);
    if (!user) throw new AppError('User not found', 404);
    return { id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, provider: user.provider, createdAt: user.createdAt };
  },

  oauthLogin: async (dto: {
    provider:   'GOOGLE' | 'GITHUB';
    providerId: string;
    email:      string;
    name:       string;
    avatarUrl:  string | null;
  }): Promise<IAuthResponse> => {
    let user = await userRepository.findByProviderId(dto.provider, dto.providerId);

    if (!user) {
      // Puede que ya exista por email (cuenta local) — vinculamos el provider
      const existing = await userRepository.findByEmail(dto.email);
      if (existing) {
        user = await userRepository.linkOAuthProvider(existing.id, dto.provider, dto.providerId, dto.avatarUrl);
      } else {
        user = await userRepository.createOAuth(dto);
      }
    }

    const tokens = buildTokens(user.id, user.email);
    await userRepository.saveRefreshToken(user.id, tokens.refreshToken, getRefreshExpiry());

    return {
      user: { id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, createdAt: user.createdAt },
      tokens,
    };
  },
};
