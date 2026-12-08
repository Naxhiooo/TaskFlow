import { userRepository } from '../repositories/user.repository';
import { projectRepository } from '../repositories/project.repository';
import { activityRepository } from '../repositories/activity.repository';
import { activityLog } from './activity.service';
import { realtime } from './realtime.service';
import { comparePassword, hashPassword } from '../utils/hash.utils';
import { afterSave } from '../utils/after-save.utils';
import { DELETED_USER_NAME, isDeletedAccount } from '../utils/deleted-account.utils';
import { AppError } from '../middlewares/error.middleware';
import { removeAvatarFile, uploadedAvatarName } from '../config/upload.config';

const NOT_FOUND = 'Usuario no encontrado';

/** «A», «B» y «C». */
const quoted = (names: string[]): string => {
  const all = names.map((name) => `«${name}»`);
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} y ${all[all.length - 1]}` : all[0];
};

export const userService = {
  getMe: async (userId: string) => {
    const user = await userRepository.findPublicById(userId);
    // A deleted account is gone, even for an access token still alive for a few minutes after it.
    if (!user || isDeletedAccount(user)) throw new AppError(NOT_FOUND, 404);
    return user;
  },

  updateMe: async (userId: string, dto: { name?: string; avatarUrl?: string }) => {
    if (!dto.name?.trim() && !dto.avatarUrl) {
      throw new AppError('Nada que actualizar', 400);
    }

    const data: { name?: string; avatarUrl?: string } = {};
    if (dto.name?.trim()) data.name = dto.name.trim();
    if (dto.avatarUrl)    data.avatarUrl = dto.avatarUrl;

    // Nobody renames a deleted account: its name is what its tasks and comments show.
    const previous = await userRepository.findPublicById(userId);
    if (!previous || isDeletedAccount(previous)) throw new AppError(NOT_FOUND, 404);
    const updated  = await userRepository.update(userId, data);

    // A new avatar: the previous one is no longer referenced, so delete its file if it was one of our uploads.
    const oldFile = data.avatarUrl ? uploadedAvatarName(previous.avatarUrl) : null;
    if (oldFile && previous.avatarUrl !== updated.avatarUrl) await removeAvatarFile(oldFile);

    return updated;
  },

  changePassword: async (
    userId: string,
    dto: { currentPassword: string; newPassword: string },
  ) => {
    const user = await userRepository.findById(userId);
    if (!user) throw new AppError(NOT_FOUND, 404);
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

  /**
   * Deletes the account, confirmed with its password or, if it has none (Google or GitHub), with its address. What
   * the user wrote stays in its projects, signed «Usuario eliminado»; the rest of what was theirs goes
   * (userRepository.deleteAccount). Refused while they own a project: they hand it over or delete it first, or it
   * would be left without an owner.
   */
  deleteMe: async (userId: string, dto: { password?: string; email?: string }) => {
    const user = await userRepository.findById(userId);
    if (!user || isDeletedAccount(user)) throw new AppError(NOT_FOUND, 404);

    if (user.passwordHash) {
      if (!dto.password || !(await comparePassword(dto.password, user.passwordHash))) {
        throw new AppError('La contraseña es incorrecta.', 400);
      }
    } else if ((dto.email ?? '').trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new AppError('Escribe tu correo tal como aparece en tu perfil para confirmar.', 400);
    }

    const { owned, projectIds, assigned } = await userRepository.deleteAccount(user.id, user.email);
    if (owned.length) {
      throw new AppError(
        `Eres dueño de ${quoted(owned)}: transfiere ${owned.length > 1 ? 'esos proyectos' : 'ese proyecto'} a otro miembro `
        + `o elimína${owned.length > 1 ? 'los' : 'lo'} antes de borrar tu cuenta.`,
        409,
      );
    }

    // The account is deleted: what follows only tells others, and a failure in it is logged, not answered.
    realtime.disconnectUser(user.id);
    for (const projectId of projectIds) {
      await realtime.tasksChanged(projectId, assigned.filter((a) => a.projectId === projectId).map((a) => a.taskId));
      await activityLog.record({
        action: 'member.left', projectId, userId: user.id, entityId: user.id, entityType: 'member', metadata: {},
      });
    }
    await afterSave('Deleted account taken out of the activity log', async () => {
      const mentioned = [...new Set([...projectIds, ...(await activityRepository.projectsOf(user.id))])];
      const namesakes = new Set(await projectRepository.projectIdsWithMemberNamed(mentioned, user.name));
      await activityRepository.forgetUser(user, mentioned.filter((id) => !namesakes.has(id)), DELETED_USER_NAME);
    });
    const avatar = uploadedAvatarName(user.avatarUrl);
    if (avatar) await removeAvatarFile(avatar);

    return { message: 'Tu cuenta fue eliminada.' };
  },
};
