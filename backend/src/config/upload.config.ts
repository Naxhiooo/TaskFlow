import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import { AppError } from '../middlewares/error.middleware';
import type { Request } from 'express';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, 'uploads/avatars'),
  filename:    (_req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const name = crypto.randomBytes(16).toString('hex');
    cb(null, `${name}${ext}`);
  },
});

const fileFilter = (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
  else cb(new AppError('Solo se permiten imágenes (jpg, png, webp, gif)', 400));
};

export const avatarUpload = multer({ storage, fileFilter, limits: { fileSize: MAX_SIZE_BYTES } });
