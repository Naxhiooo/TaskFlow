import { promises as fs } from 'fs';
import { detectImageExtension, saveAvatar, removeAvatarFile } from '../config/upload.config';
import { AppError } from '../middlewares/error.middleware';

const PNG  = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const JPG  = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

const upload = (buffer: Buffer, originalname: string, mimetype: string) =>
  ({ buffer, originalname, mimetype }) as Express.Multer.File;

// ── Tests ──────────────────────────────────────────────────────────────
describe('detectImageExtension', () => {
  it.each([['png', PNG], ['jpg', JPG], ['webp', WEBP]])('recognises %s by its first bytes', (ext, bytes) => {
    expect(detectImageExtension(bytes)).toBe(ext);
  });

  it.each([
    ['HTML', '<html><script>alert(1)</script></html>'],
    ['SVG',  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
    ['GIF',  'GIF89a\x01\x00\x01\x00'],
    ['an empty file', ''],
  ])('refuses %s', (_kind, content) => {
    expect(detectImageExtension(Buffer.from(content))).toBeNull();
  });
});

describe('saveAvatar', () => {
  let writeFile: jest.SpyInstance;

  beforeEach(() => {
    jest.spyOn(fs, 'mkdir').mockResolvedValue(undefined);
    writeFile = jest.spyOn(fs, 'writeFile').mockResolvedValue(undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('names the file after the detected type, whatever the client called it or declared', async () => {
    const name = await saveAvatar(upload(PNG, 'foto.html', 'text/html'));

    expect(name).toMatch(/^[0-9a-f]{32}\.png$/);
    expect(writeFile).toHaveBeenCalledWith(expect.stringContaining(name), PNG);
  });

  it('refuses a file that is not a JPG, PNG or WebP image, even if it claims to be one', async () => {
    await expect(saveAvatar(upload(Buffer.from('<html>x</html>'), 'a.png', 'image/png'))).rejects.toThrow(AppError);
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe('removeAvatarFile', () => {
  afterEach(() => jest.restoreAllMocks());

  it('deletes one of our stored files', async () => {
    const unlink = jest.spyOn(fs, 'unlink').mockResolvedValue(undefined);

    await removeAvatarFile(`${'c'.repeat(32)}.webp`);

    expect(unlink).toHaveBeenCalledTimes(1);
  });

  it('ignores any other name, so it cannot be pointed outside the avatars folder', async () => {
    const unlink = jest.spyOn(fs, 'unlink').mockResolvedValue(undefined);

    await removeAvatarFile('../../.env');
    await removeAvatarFile('avatar.png');

    expect(unlink).not.toHaveBeenCalled();
  });
});
