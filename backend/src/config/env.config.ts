import * as dotenv from 'dotenv';

dotenv.config();

// Express "trust proxy": how many proxies are in front (a number), true, or their addresses
// ("loopback, 10.0.0.0/8"). Behind a proxy and without it, every user has the proxy's IP, and shares
// its rate-limit counters.
const trustProxy = (value = ''): boolean | number | string => {
  const v = value.trim();
  if (v === '' || v === 'false') return false;
  if (v === 'true') return true;
  return /^\d+$/.test(v) ? Number(v) : v;
};

export const env = {
  node: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),

  app: {
    url: process.env.APP_URL ?? 'http://localhost:3000',
  },

  database: {
    url: process.env.DATABASE_URL ?? '',
  },

  mongo: {
    uri: process.env.MONGO_URI ?? '',
  },

  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD ?? '',
  },

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET ?? '',
    refreshSecret: process.env.JWT_REFRESH_SECRET ?? '',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  },

  cors: {
    frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:4200',
  },

  trustProxy: trustProxy(process.env.TRUST_PROXY),

  // Requests per window: `max` for each signed-in user (or IP, when anonymous), `authMax` for each
  // sign-in, registration, verification and password-change counter, and `loginIpMax` for the failed
  // sign-ins of one IP across every address.
  rateLimit: {
    windowMs:   Number(process.env.RATE_LIMIT_WINDOW_MS ?? 15 * 60 * 1000),
    max:        Number(process.env.RATE_LIMIT_MAX ?? 600),
    authMax:    Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10),
    loginIpMax: Number(process.env.LOGIN_IP_RATE_LIMIT_MAX ?? 100),
  },

  smtp: {
    host:     process.env.SMTP_HOST ?? 'smtp.gmail.com',
    port:     Number(process.env.SMTP_PORT ?? 587),
    user:     process.env.SMTP_USER ?? '',
    pass:     process.env.SMTP_PASS ?? '',
    from:     process.env.EMAIL_FROM ?? 'TaskFlow <no-reply@taskflow.app>',
  },

  oauth: {
    google: {
      clientId:     process.env.GOOGLE_CLIENT_ID     ?? '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    },
    github: {
      clientId:     process.env.GITHUB_CLIENT_ID     ?? '',
      clientSecret: process.env.GITHUB_CLIENT_SECRET ?? '',
    },
  },
} as const;
