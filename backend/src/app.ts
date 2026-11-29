import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import path from 'path';
import { env } from './config/env.config';
import { globalRateLimit } from './middlewares/rate-limit.middleware';
import { errorMiddleware } from './middlewares/error.middleware';
import passport from './config/passport.config';
import { serveUploads } from './config/upload.config';
import router from './routes/index';

const app = express();

// So req.ip is the user's address behind a reverse proxy (TRUST_PROXY), which the rate limits count by.
app.set('trust proxy', env.trustProxy);

// ── Security ────────────────────────────────────────
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: env.cors.frontendUrl, credentials: true }));
app.use(globalRateLimit);

// ── Passport ─────────────────────────────────────────
app.use(passport.initialize());

// ── Parsing ─────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(compression());

// ── Logging ─────────────────────────────────────────
if (env.node !== 'test') {
  app.use(morgan(env.node === 'production' ? 'combined' : 'dev'));
}

// ── Static files ─────────────────────────────────────
app.use('/uploads', serveUploads(path.join(process.cwd(), 'uploads')));

// ── Routes ───────────────────────────────────────────
app.use('/api/v1', router);

// ── Error handler ────────────────────────────────────
app.use(errorMiddleware);

export default app;
