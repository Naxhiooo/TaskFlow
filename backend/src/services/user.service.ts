import { userRepository } from '../repositories/user.repository';
import { comparePassword, hashPassword } from '../utils/hash.utils';
import { AppError } from '../middlewares/error.middleware';
import { removeAvatarFile } from '../config/upload.config';

export const userService = {
  getMe: async (userId: string) => {
    const user = await userRepository.findPublicById(userId);
    if (!user) throw new AppError('Usuario no encontrado', 404);
    return user;
  },

  updateMe: async (
    userId: string,
    dto: { name?: string; avatarUrl?: string },
    avatarPrefix?: string,
  ) => {
    if (!dto.name?.trim() && !dto.avatarUrl) {
      throw new AppError('Nada que actualizar', 400);
    }

    const data: { name?: string; avatarUrl?: string } = {};
    if (dto.name?.trim()) data.name = dto.name.trim();
    if (dto.avatarUrl)    data.avatarUrl = dto.avatarUrl;

    const previous = data.avatarUrl ? await userRepository.findPublicById(userId) : null;
    const updated  = await userRepository.update(userId, data);

    // The previous avatar is no longer referenced: delete its file if it was one of our uploads.
    const old = previous?.avatarUrl;
    if (old && avatarPrefix && old !== updated.avatarUrl && old.startsWith(avatarPrefix)) {
      await removeAvatarFile(old.slice(avatarPrefix.length));
    }

    return updated;
  },

  changePassword: async (
    userId: string,
    dto: { currentPassword: string; newPassword: string },
  ) => {
    const user = await userRepository.findById(userId);
    if (!user) throw new AppError('Usuario no encontrado', 404);
    // A local account linked to Google or GitHub keeps its password, and can change it.
    if (!user.passwordHash) {
      throw new AppError('Tu cuenta no tiene contraseña: entras con Google o GitHub.', 400);
    }

    const valid = await comparePassword(dto.currentPassword, user.passwordHash);
    if (!valid) throw new AppError('La contraseña actual es incorrecta.', 400);

    if (dto.newPassword.length < 8) {
      throw new AppError('La nueva contraseña debe tener al menos 8 caracteres.', 400);
    }

    const passwordHash = await hashPassword(dto.newPassword);
    await userRepository.update(userId, { passwordHash });
    // Every existing session ends with the old password, including any refresh token someone stole.
    await userRepository.deleteAllRefreshTokens(userId);
    return { message: 'Contraseña actualizada correctamente.' };
  },
};
