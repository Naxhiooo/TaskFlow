import { randomUUID } from 'crypto';
import { User } from '@prisma/client';
import { userRepository } from '../repositories/user.repository';
import { verificationRepository } from '../repositories/verification.repository';
import { emailService } from './email.service';
import { emailQueue } from './email-queue.service';
import { projectService } from './project.service';
import { invitationRepository } from '../repositories/invitation.repository';
import { hashPassword, comparePassword, verifyPassword } from '../utils/hash.utils';
import {
  signAccessToken, signRefreshToken, verifyRefreshToken, sessionIdOf,
  signPasswordResetToken, readPasswordResetToken, passwordResetMatches,
} from '../utils/jwt.utils';
import { getIo } from '../config/io.config';
import { AppError } from '../middlewares/error.middleware';
import { IRegisterDto, IUserPublic } from '../interfaces/user.interface';
import { ILoginDto, IAuthResponse, IAuthTokens, IJwtPayload } from '../interfaces/auth.interface';

const ACCESS_EXPIRES_DAYS = 7;

// Registering again over a pending account sends a new email: at most one per address in this window,
// so the address cannot be flooded with TaskFlow emails.
const REREGISTER_COOLDOWN_MS = 2 * 60 * 1000;

// When the last password reset email went to each account, and the last notice that someone tried to register its
// address again, so that one address cannot be flooded with those either. In memory: a restart or another instance
// forgets them, and the limit per IP still applies.
const lastResetEmail = new Map<string, number>();
const lastAccountNotice = new Map<string, number>();

/** Whether this account may get one more of these emails now (and if so, counts it): one per REREGISTER_COOLDOWN_MS. */
const claimEmailSlot = (sent: Map<string, number>, userId: string): boolean => {
  const now = Date.now();
  for (const [id, at] of sent) if (now - at >= REREGISTER_COOLDOWN_MS) sent.delete(id);
  if (sent.has(userId)) return false;
  sent.set(userId, now);
  return true;
};

// Registering, signing in and the recovery forms answer the same whether or not the address has an account, and
// whatever kind of account it is, so they do not reveal which addresses have one.
const REGISTER_MESSAGE = 'Te enviamos un correo de verificación. Revisa tu bandeja de entrada.';
const REGISTER_TOO_SOON = 'Ya enviamos un enlace a este correo hace un momento. Espera un par de minutos antes de volver a registrarte.';
const INVALID_CREDENTIALS = 'Correo o contraseña incorrectos. Si creaste tu cuenta con Google o GitHub, entra con ese botón.';
const RESEND_MESSAGE = 'Si hay una cuenta pendiente de verificar con ese correo, te enviamos un enlace nuevo. Revisa tu bandeja de entrada.';
const FORGOT_MESSAGE = 'Si hay una cuenta con ese correo, te enviamos un enlace para elegir una contraseña nueva. Revisa tu bandeja de entrada.';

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

/** An invitation still open for this address: the one that brought someone to register. */
const openInvitationFor = async (token: string | undefined, email: string) => {
  if (!token) return null;
  const invitation = await invitationRepository.findByToken(token);
  const open = invitation?.status === 'PENDING' && invitation.expiresAt > new Date() && invitation.email === email;
  return open ? invitation : null;
};

/**
 * Someone registered an address that already has a verified account. The answer is the one a new registration gets,
 * and so is its cost (the password is hashed anyway); the owner gets an email saying how to sign in instead. At most
 * one every couple of minutes: until then it answers, as soon, as registering again too soon does.
 */
const answerExistingAccount = async (user: User, dto: IRegisterDto): Promise<{ message: string }> => {
  if (!claimEmailSlot(lastAccountNotice, user.id)) throw new AppError(REGISTER_TOO_SOON, 429);
  await hashPassword(dto.password);

  const invitation = await openInvitationFor(dto.invitationToken, user.email);
  emailQueue.add('Account exists notice', () => emailService.sendAccountExistsEmail(user.email, user.name, {
    signsInWith:     user.passwordHash ? 'password' : user.provider,
    invitationToken: invitation?.token,
  }));
  return { message: REGISTER_MESSAGE };
};

export const authService = {
  register: async (dto: IRegisterDto): Promise<{ message: string }> => {
    const existing = await userRepository.findByEmail(dto.email);
    if (existing?.emailVerified) return answerExistingAccount(existing, dto);

    // An account that was never verified does not block the address: whoever registers again replaces
    // its name and password, and the links sent before stop working. Otherwise anyone could register
    // someone else's address first and choose the password of that account.
    if (existing) {
      const latest = await verificationRepository.findLatestByUserId(existing.id);
      if (latest && Date.now() - latest.createdAt.getTime() < REREGISTER_COOLDOWN_MS) {
        throw new AppError(REGISTER_TOO_SOON, 429);
      }
    }

    const passwordHash = await hashPassword(dto.password);

    let userId: string;
    if (existing) {
      const { count } = await userRepository.replacePendingRegistration(existing.id, { name: dto.name, passwordHash });
      // Verified while this password was being hashed: it answers like any registration, and changes nothing.
      if (!count) return { message: REGISTER_MESSAGE };
      userId = existing.id;
    } else {
      userId = (await userRepository.create({ ...dto, passwordHash })).id;
    }

    await verificationRepository.deleteByUserId(userId);
    const verification = await verificationRepository.create(userId);
    // An invitation to this address rides along in the verification link (an invitation to another address
    // is ignored, and the answer does not say so). Verifying still takes the link and the password.
    const invitation = await openInvitationFor(dto.invitationToken, dto.email);
    // Through the queue, like every account email: the answer does not wait for the SMTP server, nor fails with it
    // (an email that fails is tried again). Nor can the time of an SMTP round trip tell a new account from an
    // existing one: neither answer waits for its email.
    emailQueue.add('Verification', () => emailService.sendVerificationEmail(dto.email, dto.name, verification.token, invitation?.token));

    return { message: REGISTER_MESSAGE };
  },

  login: async (dto: ILoginDto): Promise<IAuthResponse> => {
    const user = await userRepository.findByEmail(dto.email);

    // The password is checked first, with the same cost when there is no account or it has no password: without
    // it, the answer says nothing about the address. Only who knows the password learns the account is unverified.
    const valid = await verifyPassword(dto.password, user?.passwordHash);
    if (!user || !valid) throw new AppError(INVALID_CREDENTIALS, 401);

    if (!user.emailVerified) throw new AppError('Debes verificar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.', 403);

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

  verifyEmail: async (token: string, password: string, invitationToken?: string): Promise<IAuthResponse> => {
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

    // Registered through an invitation: the address is now proven, so they join that project. One that can no
    // longer be accepted (cancelled, expired, for another address) does not stop the account from activating.
    const projectId = invitationToken
      ? await projectService.acceptInvitation(invitationToken, user.id).then((joined) => joined.projectId, () => undefined)
      : undefined;
    // Other invitations to the address wait in the notifications.
    await projectService.notifyPendingInvitations(user.id, user.email);

    return { user, tokens, ...(projectId && { projectId }) };
  },

  /**
   * Sends a new verification link to an account that was registered and never verified, at most one per address
   * every couple of minutes (like registering again). The links sent before stop working.
   */
  resendVerification: async (email: string): Promise<{ message: string }> => {
    const user = await userRepository.findByEmailAnyCase(email);
    if (!user || user.emailVerified || !user.passwordHash) return { message: RESEND_MESSAGE };

    const latest = await verificationRepository.findLatestByUserId(user.id);
    if (latest && Date.now() - latest.createdAt.getTime() < REREGISTER_COOLDOWN_MS) return { message: RESEND_MESSAGE };

    await verificationRepository.deleteByUserId(user.id);
    const verification = await verificationRepository.create(user.id);
    // A failure is retried and logged by the queue, never answered: the answer would reveal that the address has an account.
    emailQueue.add('Verification', () => emailService.sendVerificationEmail(user.email, user.name, verification.token));
    return { message: RESEND_MESSAGE };
  },

  /** Emails a link to choose a new password: at most one per account every couple of minutes. */
  forgotPassword: async (email: string): Promise<{ message: string }> => {
    const user = await userRepository.findByEmailAnyCase(email);
    if (!user || !claimEmailSlot(lastResetEmail, user.id)) return { message: FORGOT_MESSAGE };

    const token = signPasswordResetToken(user.id, user.passwordHash);
    emailQueue.add('Password reset', () => emailService.sendPasswordResetEmail(user.email, user.name, token));
    return { message: FORGOT_MESSAGE };
  },

  /**
   * Saves the password chosen with a reset link. Like any password change, it ends every session of the account;
   * the pending verification links go too, since the link already proved access to the inbox.
   */
  resetPassword: async (token: string, password: string): Promise<{ message: string }> => {
    const invalid = () => new AppError('El enlace para cambiar la contraseña no es válido o ya venció. Pide uno nuevo.', 400);

    const link = readPasswordResetToken(token);
    if (!link) throw invalid();
    const user = await userRepository.findById(link.userId);
    if (!user || !passwordResetMatches(link.fingerprint, user.passwordHash)) throw invalid();

    const passwordHash = await hashPassword(password);
    const { count } = await userRepository.resetPassword(user.id, user.passwordHash, passwordHash);
    if (!count) throw invalid();

    await userRepository.deleteAllRefreshTokens(user.id);
    await verificationRepository.deleteByUserId(user.id);
    return { message: 'Listo: ya puedes iniciar sesión con tu contraseña nueva.' };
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
    // A new account, or one whose address the provider has just proven: invitations to it may be waiting.
    let activated = false;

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
        activated = unverified;
      } else {
        user = await userRepository.createOAuth(dto);
        activated = true;
      }
    }

    if (activated) await projectService.notifyPendingInvitations(user.id, user.email);

    const tokens = buildTokens(user.id, user.email);
    await userRepository.saveRefreshToken(user.id, tokens.refreshToken, getRefreshExpiry());

    return { user: publicUser(user), tokens };
  },
};
