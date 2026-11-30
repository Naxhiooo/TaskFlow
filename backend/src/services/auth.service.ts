import { randomUUID } from 'crypto';
import { User } from '@prisma/client';
import { userRepository } from '../repositories/user.repository';
import { verificationRepository } from '../repositories/verification.repository';
import { emailService } from './email.service';
import { hashPassword, comparePassword } from '../utils/hash.utils';
import { signAccessToken, signRefreshToken, verifyRefreshToken, sessionIdOf } from '../utils/jwt.utils';
import { getIo } from '../config/io.config';
import { AppError } from '../middlewares/error.middleware';
import { ICreateUserDto, IUserPublic } from '../interfaces/user.interface';
import { ILoginDto, IAuthResponse, IAuthTokens, IJwtPayload } from '../interfaces/auth.interface';

const ACCESS_EXPIRES_DAYS = 7;

// Registering again over a pending account sends a new email: at most one per address in this window,
// so the address cannot be flooded with TaskFlow emails.
const REREGISTER_COOLDOWN_MS = 2 * 60 * 1000;

export const OAUTH_UNVERIFIED_EMAIL = 'Tu cuenta de Google o GitHub no tiene un correo verificado.';

// A sign-in starts a session (sid) and renewing the tokens keeps it, so logging out can close the sockets
// opened with any access token of that session, and only those.
const buildTokens = (userId: string, email: string, sid: string = randomUUID()): IAuthTokens => ({
  accessToken:  signAccessToken({ sub: userId, email, sid }),
  refreshToken: signRefreshToken({ sub: userId, email, sid }),
});

const invalidRefreshToken = () => new AppError('Invalid or expired refresh token', 401);

const getRefreshExpiry = (): Date => {
  const date = new Date();
  date.setDate(date.getDate() + ACCESS_EXPIRES_DAYS);
  return date;
};

// The user as the SPA keeps it after signing in (it needs `provider` to show the password settings).
const publicUser = (user: Pick<User, 'id' | 'name' | 'email' | 'avatarUrl' | 'provider' | 'createdAt' | 'passwordHash'>): IUserPublic => ({
  id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, provider: user.provider,
  hasPassword: user.passwordHash !== null, createdAt: user.createdAt,
});

export const authService = {
  register: async (dto: ICreateUserDto): Promise<{ message: string }> => {
    const existing = await userRepository.findByEmail(dto.email);
    if (existing?.emailVerified) throw new AppError('Email already in use', 409);

    // An account that was never verified does not block the address: whoever registers again replaces
    // its name and password, and the links sent before stop working. Otherwise anyone could register
    // someone else's address first and choose the password of that account.
    if (existing) {
      const latest = await verificationRepository.findLatestByUserId(existing.id);
      if (latest && Date.now() - latest.createdAt.getTime() < REREGISTER_COOLDOWN_MS) {
        throw new AppError('Ya enviamos un enlace a este correo hace un momento. Espera un par de minutos antes de volver a registrarte.', 429);
      }
    }

    const passwordHash = await hashPassword(dto.password);

    let userId: string;
    if (existing) {
      const { count } = await userRepository.replacePendingRegistration(existing.id, { name: dto.name, passwordHash });
      if (!count) throw new AppError('Email already in use', 409);
      userId = existing.id;
    } else {
      userId = (await userRepository.create({ ...dto, passwordHash })).id;
    }

    await verificationRepository.deleteByUserId(userId);
    const verification = await verificationRepository.create(userId);
    await emailService.sendVerificationEmail(dto.email, dto.name, verification.token);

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

    return { user: publicUser(user), tokens };
  },

  refresh: async (refreshToken: string): Promise<IAuthTokens> => {
    let payload: IJwtPayload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw invalidRefreshToken();
    }

    // Each refresh token works once. Two tabs renewing at the same moment send the same one: only the
    // first gets a new pair, and the SPA makes the other reuse it.
    const tokens = buildTokens(payload.sub, payload.email, payload.sid);
    const rotated = await userRepository.rotateRefreshToken(refreshToken, payload.sub, tokens.refreshToken, getRefreshExpiry());
    if (!rotated) throw invalidRefreshToken();

    return tokens;
  },

  logout: async (refreshToken: string): Promise<void> => {
    const { count } = await userRepository.deleteRefreshToken(refreshToken);

    // Access tokens cannot be revoked, but the sockets of this session should not keep receiving the
    // user's notifications: close them. The token was stored, so it is ours and its sid can be trusted.
    const sid = count ? sessionIdOf(refreshToken) : undefined;
    if (sid) getIo()?.in(`session:${sid}`).disconnectSockets(true);
  },

  verifyEmail: async (token: string, password: string): Promise<IAuthResponse> => {
    const record = await verificationRepository.findByToken(token);
    if (!record) throw new AppError('El enlace de verificación no es válido.', 400);
    if (record.expiresAt < new Date()) throw new AppError('El enlace de verificación ha expirado. Regístrate de nuevo.', 400);

    // The link proves access to the inbox and the password proves that this is who registered. Both are
    // needed: with the link alone, the owner of the address would activate an account whose password
    // someone else chose. (400, not 401: the SPA treats any 401 as an expired session.)
    const { passwordHash } = record.user;
    if (!passwordHash || !(await comparePassword(password, passwordHash))) {
      throw new AppError('La contraseña no coincide con la de este registro.', 400);
    }

    // Activate only if nothing changed while the password was being checked: a registration made in
    // between replaces the password and the links, and must not be the one that gets verified.
    if (!(await verificationRepository.activate(record.userId, token, passwordHash))) {
      throw new AppError('Este enlace ya no es válido. Usa el del último correo que recibiste o regístrate de nuevo.', 400);
    }

    // Already the public fields (with hasPassword).
    const user = await userRepository.findPublicById(record.userId);
    if (!user) throw new AppError('User not found', 404);

    const tokens = buildTokens(user.id, user.email);
    await userRepository.saveRefreshToken(user.id, tokens.refreshToken, getRefreshExpiry());

    return { user, tokens };
  },

  getMe: async (userId: string) => {
    const user = await userRepository.findPublicById(userId);
    if (!user) throw new AppError('User not found', 404);
    return user;
  },

  oauthLogin: async (dto: {
    provider:      'GOOGLE' | 'GITHUB';
    providerId:    string;
    email:         string;
    emailVerified: boolean;
    name:          string;
    avatarUrl:     string | null;
  }): Promise<IAuthResponse> => {
    let user = await userRepository.findByProviderId(dto.provider, dto.providerId);

    if (!user) {
      // A new link is made through the address, so it must be one the provider has verified.
      if (!dto.email || !dto.emailVerified) throw new AppError(OAUTH_UNVERIFIED_EMAIL, 403);

      // Puede que ya exista por email (cuenta local) — vinculamos el provider
      const existing = await userRepository.findByEmailAnyCase(dto.email);
      if (existing) {
        // The owner of the address has just proved it through the provider: end every other session.
        await userRepository.deleteAllRefreshTokens(existing.id);

        // If the account was never verified, whoever registered it may not own the address: drop the
        // password and name they chose, and the pending verification links.
        const unverified = !existing.emailVerified;
        // The avatar the user chose stays; the provider's is only a default.
        user = await userRepository.linkOAuthProvider(existing.id, dto.provider, dto.providerId, existing.avatarUrl ? null : dto.avatarUrl,
          unverified ? { dropPassword: true, name: dto.name } : {});
        if (unverified) await verificationRepository.deleteByUserId(existing.id);
      } else {
        user = await userRepository.createOAuth(dto);
      }
    }

    const tokens = buildTokens(user.id, user.email);
    await userRepository.saveRefreshToken(user.id, tokens.refreshToken, getRefreshExpiry());

    return { user: publicUser(user), tokens };
  },
};
