import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import { promises as fs } from 'fs';
import express, { Request, Response, NextFunction, RequestHandler } from 'express';
import { AppError } from '../middlewares/error.middleware';
import { env } from './env.config';

const MAX_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export const AVATAR_DIR = path.join(process.cwd(), 'uploads', 'avatars');

/** Where avatars are served. The database stores this path plus the file name, relative to the site. */
export const AVATAR_URL_PATH = '/uploads/avatars/';

// The type of an avatar is decided by its first bytes, never by the file name or the Content-Type the
// client sends, and the stored file always gets the extension of that type. Anything else (HTML, SVG,
// scripts…) is refused, so /uploads only ever serves these images.
const SIGNATURES: Array<{ ext: string; matches: (b: Buffer) => boolean }> = [
  { ext: 'jpg',  matches: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png',  matches: (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', matches: (b) => b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
];

export const detectImageExtension = (data: Buffer): string | null =>
  SIGNATURES.find((s) => s.matches(data))?.ext ?? null;

// The profile form sends one `avatar` file and one `name` field: anything beyond that is refused before it
// is kept in memory.
const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: MAX_SIZE_BYTES, files: 1, fields: 2, fieldSize: 1024, parts: 3 },
});

/** Parses a multipart body with an optional `avatar` file. Every upload error answers 400, not 500. */
export const avatarUpload = (req: Request, res: Response, next: NextFunction): void => {
  upload.single('avatar')(req, res, (err: unknown) => {
    if (!err || err instanceof AppError) { next(err); return; }
    // Size limits come as MulterError; a malformed body (no boundary, truncated…) as a plain Error.
    const tooBig = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
    next(new AppError(tooBig ? 'La imagen no puede superar 2 MB.' : 'No se pudo procesar la imagen.', 400));
  });
};

/**
 * Serves stored uploads as inert files: even opened directly, nothing in them can run or load anything.
 * (X-Content-Type-Options is also set by helmet; it is repeated here so the rule does not depend on it.)
 */
export const serveUploads = (dir: string): RequestHandler =>
  express.static(dir, {
    setHeaders: (res) => {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  });

/** Checks the uploaded bytes and stores the avatar. Returns the stored file name. */
export const saveAvatar = async (file: Express.Multer.File): Promise<string> => {
  const ext = detectImageExtension(file.buffer);
  if (!ext) throw new AppError('Solo se permiten imágenes JPG, PNG o WebP.', 400);

  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.mkdir(AVATAR_DIR, { recursive: true });
  await fs.writeFile(path.join(AVATAR_DIR, name), file.buffer);
  return name;
};

const STORED_NAME = /^[0-9a-f]{32}\.(jpg|png|webp)$/;

/**
 * The file name of one of our uploaded avatars, from the URL stored for it; null for any other avatar (Google,
 * GitHub…). Accepts the relative path stored now and the absolute URL on APP_URL stored before.
 */
export const uploadedAvatarName = (url: string | null | undefined): string | null => {
  if (!url) return null;
  const sitePath = url.startsWith(`${env.app.url}/`) ? url.slice(env.app.url.length) : url;
  if (!sitePath.startsWith(AVATAR_URL_PATH)) return null;
  const name = sitePath.slice(AVATAR_URL_PATH.length);
  return STORED_NAME.test(name) ? name : null;
};

/** Deletes a stored avatar file, given its name. Anything that is not one of our file names is ignored. */
export const removeAvatarFile = async (name: string): Promise<void> => {
  if (!STORED_NAME.test(name)) return;
  await fs.unlink(path.join(AVATAR_DIR, name)).catch(() => undefined);
};
