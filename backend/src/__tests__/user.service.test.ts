import { userService } from '../services/user.service';
import { userRepository } from '../repositories/user.repository';
import { projectRepository } from '../repositories/project.repository';
import { activityRepository } from '../repositories/activity.repository';
import { activityLog } from '../services/activity.service';
import { realtime } from '../services/realtime.service';
import { comparePassword, hashPassword } from '../utils/hash.utils';
import { deletedAccountEmail } from '../utils/deleted-account.utils';
import { removeAvatarFile } from '../config/upload.config';
import { AppError } from '../middlewares/error.middleware';
import { env } from '../config/env.config';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/user.repository');
jest.mock('../repositories/project.repository');
jest.mock('../repositories/activity.repository');
jest.mock('../services/activity.service');
jest.mock('../services/realtime.service');
jest.mock('../utils/hash.utils');
jest.mock('../config/upload.config', () => ({
  ...jest.requireActual('../config/upload.config'),
  removeAvatarFile: jest.fn(),
}));

const PREFIX = '/uploads/avatars/';
const OLD    = `${'a'.repeat(32)}.png`;
const NEW    = `${'b'.repeat(32)}.jpg`;

const publicUser = {
  id: 'user-1', name: 'Alex Demo', email: 'demo@taskflow.dev', avatarUrl: PREFIX + OLD, provider: 'LOCAL', createdAt: new Date(),
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('userService.getMe', () => {
  it('returns the public fields, never the password hash', async () => {
    (userRepository.findPublicById as jest.Mock).mockResolvedValue(publicUser);

    await expect(userService.getMe('user-1')).resolves.toEqual(publicUser);
    expect(userRepository.findById).not.toHaveBeenCalled();
  });

  it('answers 404 when the user no longer exists', async () => {
    (userRepository.findPublicById as jest.Mock).mockResolvedValue(null);

    await expect(userService.getMe('user-1')).rejects.toThrow(new AppError('Usuario no encontrado', 404));
  });

  it('answers 404 for a deleted account, whose access token may live a few minutes more', async () => {
    (userRepository.findPublicById as jest.Mock).mockResolvedValue({ ...publicUser, email: deletedAccountEmail('user-1') });

    await expect(userService.getMe('user-1')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('userService.changePassword', () => {
  beforeEach(() => {
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'user-1', provider: 'LOCAL', passwordHash: 'old-hash' });
    (hashPassword as jest.Mock).mockResolvedValue('new-hash');
    (userRepository.update as jest.Mock).mockResolvedValue(publicUser);
  });

  it('ends every session (refresh token) once the password is changed', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(true);

    await userService.changePassword('user-1', { currentPassword: 'vieja', newPassword: 'Nueva12345' });

    expect(userRepository.update).toHaveBeenCalledWith('user-1', { passwordHash: 'new-hash' });
    expect(userRepository.deleteAllRefreshTokens).toHaveBeenCalledWith('user-1');
  });

  it('lets a local account linked to Google or GitHub change its password', async () => {
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'user-1', provider: 'GITHUB', passwordHash: 'old-hash' });
    (comparePassword as jest.Mock).mockResolvedValue(true);

    await userService.changePassword('user-1', { currentPassword: 'vieja', newPassword: 'Nueva12345' });

    expect(userRepository.update).toHaveBeenCalledWith('user-1', { passwordHash: 'new-hash' });
  });

  it('refuses an account that has no password', async () => {
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'user-1', provider: 'GOOGLE', passwordHash: null });

    await expect(userService.changePassword('user-1', { currentPassword: 'x', newPassword: 'Nueva12345' }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(userRepository.update).not.toHaveBeenCalled();
  });

  it('changes nothing when the current password is wrong', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(false);

    await expect(userService.changePassword('user-1', { currentPassword: 'mal', newPassword: 'Nueva12345' }))
      .rejects.toThrow(AppError);
    expect(userRepository.update).not.toHaveBeenCalled();
    expect(userRepository.deleteAllRefreshTokens).not.toHaveBeenCalled();
  });
});

describe('userService.updateMe', () => {
  beforeEach(() => {
    (userRepository.findPublicById as jest.Mock).mockResolvedValue(publicUser);
    (userRepository.update as jest.Mock).mockResolvedValue({ ...publicUser, avatarUrl: PREFIX + NEW });
  });

  it('deletes the previous avatar file when a new one is uploaded', async () => {
    await userService.updateMe('user-1', { avatarUrl: PREFIX + NEW });

    expect(removeAvatarFile).toHaveBeenCalledWith(OLD);
  });

  it('also finds the file of an avatar stored with the absolute URL used before', async () => {
    (userRepository.findPublicById as jest.Mock).mockResolvedValue({ ...publicUser, avatarUrl: `${env.app.url}/uploads/avatars/${OLD}` });

    await userService.updateMe('user-1', { avatarUrl: PREFIX + NEW });

    expect(removeAvatarFile).toHaveBeenCalledWith(OLD);
  });

  it.each([['https://avatars.githubusercontent.com/u/1'], [`https://otro.sitio/uploads/avatars/${OLD}`]])(
    'leaves avatars that are not our uploads alone: %s',
    async (avatarUrl) => {
      (userRepository.findPublicById as jest.Mock).mockResolvedValue({ ...publicUser, avatarUrl });

      await userService.updateMe('user-1', { avatarUrl: PREFIX + NEW });

      expect(removeAvatarFile).not.toHaveBeenCalled();
    },
  );

  it('only renames when no avatar is sent', async () => {
    await userService.updateMe('user-1', { name: '  Alex  ' });

    expect(userRepository.update).toHaveBeenCalledWith('user-1', { name: 'Alex' });
    expect(removeAvatarFile).not.toHaveBeenCalled();
  });

  it('does not rename a deleted account: its name is what its tasks and comments show', async () => {
    (userRepository.findPublicById as jest.Mock).mockResolvedValue({ ...publicUser, email: deletedAccountEmail('user-1') });

    await expect(userService.updateMe('user-1', { name: 'Alguien' })).rejects.toMatchObject({ statusCode: 404 });
    expect(userRepository.update).not.toHaveBeenCalled();
  });
});

describe('userService.deleteMe', () => {
  const user = { id: 'user-1', name: 'Alex Demo', email: 'demo@taskflow.dev', passwordHash: 'hash', avatarUrl: PREFIX + OLD };

  beforeEach(() => {
    (userRepository.findById as jest.Mock).mockResolvedValue(user);
    (comparePassword as jest.Mock).mockResolvedValue(true);
    (userRepository.deleteAccount as jest.Mock).mockResolvedValue({
      owned: [], projectIds: ['p1', 'p2'], assigned: [{ projectId: 'p1', taskId: 't1' }, { projectId: 'p1', taskId: 't2' }],
    });
    (activityRepository.projectsOf as jest.Mock).mockResolvedValue(['p2', 'p-old']);
    (projectRepository.projectIdsWithMemberNamed as jest.Mock).mockResolvedValue(['p2']);
  });

  it('asks an account with a password for it, and changes nothing when it is wrong or missing', async () => {
    (comparePassword as jest.Mock).mockResolvedValue(false);

    await expect(userService.deleteMe('user-1', { password: 'mal' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(userService.deleteMe('user-1', { email: 'demo@taskflow.dev' })).rejects.toMatchObject({ statusCode: 400 });
    expect(userRepository.deleteAccount).not.toHaveBeenCalled();
  });

  it('asks an account without a password (Google, GitHub) for its address, in any capitals', async () => {
    (userRepository.findById as jest.Mock).mockResolvedValue({ ...user, passwordHash: null });

    await expect(userService.deleteMe('user-1', { email: 'otra@taskflow.dev' })).rejects.toMatchObject({ statusCode: 400 });
    await userService.deleteMe('user-1', { email: '  Demo@TaskFlow.dev ' });

    expect(userRepository.deleteAccount).toHaveBeenCalledTimes(1);
    expect(comparePassword).not.toHaveBeenCalled();
  });

  it('refuses while the user owns projects, naming them, and leaves everything as it was', async () => {
    (userRepository.deleteAccount as jest.Mock).mockResolvedValue({ owned: ['Web', 'App', 'API'], projectIds: [], assigned: [] });

    await expect(userService.deleteMe('user-1', { password: 'buena' })).rejects.toMatchObject({
      statusCode: 409,
      message: 'Eres dueño de «Web», «App» y «API»: transfiere esos proyectos a otro miembro o elimínalos antes de borrar tu cuenta.',
    });
    expect(realtime.disconnectUser).not.toHaveBeenCalled();
    expect(activityRepository.forgetUser).not.toHaveBeenCalled();
    expect(removeAvatarFile).not.toHaveBeenCalled();
  });

  it('answers 404 for an account already deleted', async () => {
    (userRepository.findById as jest.Mock).mockResolvedValue({ ...user, email: deletedAccountEmail('user-1'), passwordHash: null });

    await expect(userService.deleteMe('user-1', { email: deletedAccountEmail('user-1') })).rejects.toMatchObject({ statusCode: 404 });
    expect(userRepository.deleteAccount).not.toHaveBeenCalled();
  });

  it('then closes their tabs, updates the boards, says they left and takes their name out of the log', async () => {
    await expect(userService.deleteMe('user-1', { password: 'buena' })).resolves.toEqual({ message: 'Tu cuenta fue eliminada.' });

    expect(userRepository.deleteAccount).toHaveBeenCalledWith('user-1', 'demo@taskflow.dev');
    expect(realtime.disconnectUser).toHaveBeenCalledWith('user-1');
    expect(realtime.tasksChanged).toHaveBeenCalledWith('p1', ['t1', 't2']);
    for (const projectId of ['p1', 'p2']) {
      expect(activityLog.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'member.left', projectId, userId: 'user-1' }));
    }
    // The projects whose log has them, but not p2, where someone else has the same name.
    expect(projectRepository.projectIdsWithMemberNamed).toHaveBeenCalledWith(['p1', 'p2', 'p-old'], 'Alex Demo');
    expect(activityRepository.forgetUser).toHaveBeenCalledWith(user, ['p1', 'p-old'], 'Usuario eliminado');
    expect(removeAvatarFile).toHaveBeenCalledWith(OLD);
  });
});
