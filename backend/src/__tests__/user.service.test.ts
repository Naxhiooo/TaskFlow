import { userService } from '../services/user.service';
import { userRepository } from '../repositories/user.repository';
import { comparePassword, hashPassword } from '../utils/hash.utils';
import { removeAvatarFile } from '../config/upload.config';
import { AppError } from '../middlewares/error.middleware';
import { env } from '../config/env.config';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/user.repository');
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
});
