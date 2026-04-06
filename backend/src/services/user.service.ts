import { userRepository } from '../repositories/user.repository';
import { comparePassword, hashPassword } from '../utils/hash.utils';
import { AppError } from '../middlewares/error.middleware';

export const userService = {
  updateMe: async (
    userId: string,
    dto: { name?: string; avatarUrl?: string },
  ) => {
    if (!dto.name?.trim() && !dto.avatarUrl) {
      throw new AppError('Nada que actualizar', 400);
    }

    const data: { name?: string; avatarUrl?: string } = {};
    if (dto.name?.trim()) data.name = dto.name.trim();
    if (dto.avatarUrl)    data.avatarUrl = dto.avatarUrl;

    return userRepository.update(userId, data);
  },

  changePassword: async (
    userId: string,
    dto: { currentPassword: string; newPassword: string },
  ) => {
    const user = await userRepository.findById(userId);
    if (!user) throw new AppError('Usuario no encontrado', 404);
    if (user.provider !== 'LOCAL' || !user.passwordHash) {
      throw new AppError('Tu cuenta usa inicio de sesión social. No puedes cambiar la contraseña.', 400);
    }

    const valid = await comparePassword(dto.currentPassword, user.passwordHash);
    if (!valid) throw new AppError('La contraseña actual es incorrecta.', 400);

    if (dto.newPassword.length < 8) {
      throw new AppError('La nueva contraseña debe tener al menos 8 caracteres.', 400);
    }

    const passwordHash = await hashPassword(dto.newPassword);
    await userRepository.update(userId, { passwordHash } as never);
    return { message: 'Contraseña actualizada correctamente.' };
  },
};
