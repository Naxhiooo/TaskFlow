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

/** A number from the environment: an empty or missing variable takes the default (validateEnv checks the rest). */
const num = (key: string, fallback: number): number => {
  const value = process.env[key]?.trim();
  return value ? Number(value) : fallback;
};

/**
 * The daily jobs run when JOBS_ENABLED says so, and by default only in production: elsewhere the reminders would
 * email whoever is in the database (the demo users of the seed, for one) through whatever SMTP server is set.
 */
const jobsEnabled = (): boolean => {
  const value = (process.env.JOBS_ENABLED ?? '').trim().toLowerCase();
  return value ? value === 'true' : process.env.NODE_ENV === 'production';
};

/** A site address from the environment, without the trailing slash. */
const origin = (value: string): string => value.trim().replace(/\/+$/, '');

const port = num('PORT', 3000);

export const env = {
  node: process.env.NODE_ENV || 'development',
  port,

  app: {
    // The API's public address: the OAuth callbacks are built from it. With a single domain, the same as
    // FRONTEND_URL.
    url: origin(process.env.APP_URL || `http://localhost:${port}`),
  },

  database: {
    url: process.env.DATABASE_URL ?? '',
  },

  mongo: {
    uri: process.env.MONGO_URI ?? '',
  },

  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: num('REDIS_PORT', 6379),
    password: process.env.REDIS_PASSWORD ?? '',
  },

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET ?? '',
    refreshSecret: process.env.JWT_REFRESH_SECRET ?? '',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  cors: {
    // The SPA's address: CORS, the OAuth redirects and the links in emails.
    frontendUrl: origin(process.env.FRONTEND_URL || 'http://localhost:4200'),
  },

  trustProxy: trustProxy(process.env.TRUST_PROXY),

  // Requests per window: `max` for each signed-in user (or IP, when anonymous), `authMax` for each
  // sign-in, registration, verification and password-change counter, and `loginIpMax` for the failed
  // sign-ins of one IP across every address.
  rateLimit: {
    windowMs:   num('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    max:        num('RATE_LIMIT_MAX', 600),
    authMax:    num('AUTH_RATE_LIMIT_MAX', 10),
    loginIpMax: num('LOGIN_IP_RATE_LIMIT_MAX', 100),
  },

  // Daily jobs inside the API (the purge of what was deleted 30 days ago; due-date reminders): from this hour on,
  // in this time zone. With several API instances, a PostgreSQL lock runs each job on one of them at a time.
  jobs: {
    enabled:  jobsEnabled(),
    timeZone: process.env.JOBS_TIME_ZONE?.trim() || 'UTC',
    hour:     num('JOBS_HOUR', 8),
  },

  smtp: {
    host:     process.env.SMTP_HOST || 'smtp.gmail.com',
    port:     num('SMTP_PORT', 587),
    user:     process.env.SMTP_USER ?? '',
    pass:     process.env.SMTP_PASS ?? '',
    from:     process.env.EMAIL_FROM || 'TaskFlow <no-reply@taskflow.app>',
  },

  // A provider is offered only with both of its credentials (validateEnv refuses one without the other).
  oauth: {
    google: {
      clientId:     process.env.GOOGLE_CLIENT_ID     ?? '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      enabled:      Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()),
    },
    github: {
      clientId:     process.env.GITHUB_CLIENT_ID     ?? '',
      clientSecret: process.env.GITHUB_CLIENT_SECRET ?? '',
      enabled:      Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim()),
    },
  },
} as const;

// ── Startup checks ───────────────────────────────────────────────────────

// Pieces of the placeholder values in .env.example. They are public, so a deployment that keeps them has no
// secrets at all.
const EXAMPLE_MARKERS = ['replace_with_', 'change_me_in_production', 'your_gmail'];
const isExample = (value: string): boolean => EXAMPLE_MARKERS.some((marker) => value.includes(marker));

/** Addresses of this same machine. */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

// What jsonwebtoken accepts as expiresIn: seconds, or the format of the `ms` package (15m, 7d, 2 days…).
const DURATION = /^\d+(\.\d+)?\s*(ms|msecs?|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|y|yrs?|years?)?$/i;

const list = (keys: string[]): string => keys.join(', ');

export interface EnvCheck {
  /** Problems that stop the API. */
  errors: string[];
  /** Problems worth knowing about that do not stop it. */
  warnings: string[];
}

/**
 * Checks the configuration when the API starts, so that a missing, malformed or example value stops it with a
 * clear message, instead of failing later or running with the public secrets of .env.example. The messages
 * name the variables, never their values.
 */
export const validateEnv = (source: NodeJS.ProcessEnv = process.env): EnvCheck => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const get = (key: string): string => source[key]?.trim() ?? '';
  const production = get('NODE_ENV') === 'production';

  const nodeEnv = get('NODE_ENV');
  if (nodeEnv && !['development', 'production', 'test'].includes(nodeEnv)) {
    errors.push('NODE_ENV must be development, production or test.');
  }
  const portValue = get('PORT');
  if (portValue && !(/^\d+$/.test(portValue) && Number(portValue) >= 1 && Number(portValue) <= 65535)) {
    errors.push('PORT must be a port number (1-65535).');
  }

  // ── Databases
  if (!/^postgres(ql)?:\/\/.+/.test(get('DATABASE_URL'))) {
    errors.push('DATABASE_URL must be a PostgreSQL connection URL (postgresql://user:password@host:5432/database).');
  }
  if (!/^mongodb(\+srv)?:\/\/.+/.test(get('MONGO_URI'))) {
    errors.push('MONGO_URI must be a MongoDB connection URL (mongodb://user:password@host:27017/database).');
  }
  // docker-compose creates the databases with POSTGRES_PASSWORD and MONGO_PASSWORD from this same file, so a URL
  // with another password could not connect to a new database.
  for (const [urlKey, passwordKey] of [['DATABASE_URL', 'POSTGRES_PASSWORD'], ['MONGO_URI', 'MONGO_PASSWORD']] as const) {
    const password = get(passwordKey);
    let inUrl = '';
    try { inUrl = decodeURIComponent(new URL(get(urlKey)).password); } catch { /* a malformed URL is reported above */ }
    if (password && inUrl && inUrl !== password) {
      warnings.push(`${passwordKey} differs from the password in ${urlKey}: docker-compose creates the database with ${passwordKey}.`);
    }
  }
  if (production) {
    for (const key of ['DATABASE_URL', 'MONGO_URI', 'POSTGRES_PASSWORD', 'MONGO_PASSWORD', 'REDIS_PASSWORD']) {
      if (isExample(get(key))) errors.push(`${key} still has the example password from .env.example.`);
    }
  }

  // ── Tokens
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    const value = get(key);
    if (!value) errors.push(`${key} is required.`);
    else if (isExample(value)) errors.push(`${key} still has the example value from .env.example: generate a new one.`);
    else if (value.length < 32) errors.push(`${key} must be at least 32 characters long.`);
  }
  if (get('JWT_ACCESS_SECRET') && get('JWT_ACCESS_SECRET') === get('JWT_REFRESH_SECRET')) {
    errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different.');
  }
  for (const key of ['JWT_ACCESS_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN']) {
    if (get(key) && !DURATION.test(get(key))) errors.push(`${key} must be a duration such as 15m or 7d.`);
  }

  // ── Public addresses
  for (const key of ['APP_URL', 'FRONTEND_URL']) {
    const value = get(key);
    if (!value) {
      if (production) errors.push(`${key} is required in production: the public address, such as https://taskflow.example.com.`);
      continue;
    }
    let url: URL | null = null;
    try { url = new URL(value); } catch { /* reported below */ }
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash) {
      errors.push(`${key} must be an address with no path, such as https://taskflow.example.com.`);
    } else if (production && url.protocol !== 'https:') {
      warnings.push(`${key} uses http in production: tokens and passwords would travel unencrypted.`);
    }
  }

  // ── Limits and proxy
  for (const key of ['RATE_LIMIT_WINDOW_MS', 'RATE_LIMIT_MAX', 'AUTH_RATE_LIMIT_MAX', 'LOGIN_IP_RATE_LIMIT_MAX']) {
    const value = get(key);
    if (value && !(/^\d+$/.test(value) && Number(value) > 0)) errors.push(`${key} must be a whole number greater than 0.`);
  }
  if (production && !get('TRUST_PROXY')) {
    warnings.push('TRUST_PROXY is empty: behind a reverse proxy every user would share its IP, and its rate limits.');
  }

  // ── Daily jobs
  if (get('JOBS_ENABLED') && !['true', 'false'].includes(get('JOBS_ENABLED').toLowerCase())) {
    errors.push('JOBS_ENABLED must be true or false.');
  }
  if (get('JOBS_TIME_ZONE')) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: get('JOBS_TIME_ZONE') });
    } catch {
      errors.push('JOBS_TIME_ZONE must be a time zone such as America/Santiago or UTC.');
    }
  }
  if (get('JOBS_HOUR') && !(/^\d{1,2}$/.test(get('JOBS_HOUR')) && Number(get('JOBS_HOUR')) <= 23)) {
    errors.push('JOBS_HOUR must be an hour of the day, from 0 to 23.');
  }

  // ── Email
  const exampleSmtp = ['SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM'].filter((key) => isExample(get(key)));
  if (exampleSmtp.length) {
    const one = exampleSmtp.length === 1;
    (production ? errors : warnings).push(
      `${list(exampleSmtp)} ${one ? 'has the example value' : 'have the example values'} from .env.example: no email would be sent.`,
    );
  } else if ((!get('SMTP_USER') || !get('SMTP_PASS')) && !LOCAL_HOSTS.includes(get('SMTP_HOST').toLowerCase())) {
    // A server on this machine (Mailpit in development, a local relay) takes mail without signing in.
    warnings.push('SMTP_USER or SMTP_PASS is empty: verification and invitation emails will fail unless the SMTP server needs no sign-in.');
  }

  // ── OAuth
  for (const [id, secret] of [['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']] as const) {
    if (Boolean(get(id)) !== Boolean(get(secret))) {
      errors.push(`${id} and ${secret} go together: set both to offer that sign-in, or leave both empty.`);
    }
  }

  return { errors, warnings };
};
