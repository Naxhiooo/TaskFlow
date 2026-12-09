import { validateEnv } from '../config/env.config';

// A valid development configuration; each test changes what it checks.
const base: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  PORT: '3000',
  DATABASE_URL: 'postgresql://taskflow:secreto-db@localhost:5432/taskflow_db',
  POSTGRES_PASSWORD: 'secreto-db',
  MONGO_URI: 'mongodb://taskflow:secreto-mongo@localhost:27017/taskflow_logs?authSource=admin',
  MONGO_PASSWORD: 'secreto-mongo',
  JWT_ACCESS_SECRET: 'a'.repeat(64),
  JWT_REFRESH_SECRET: 'b'.repeat(64),
  SMTP_USER: 'correo@ejemplo.dev',
  SMTP_PASS: 'clave-smtp',
  FRONTEND_URL: 'http://localhost:4200',
};

const production: NodeJS.ProcessEnv = {
  ...base,
  NODE_ENV: 'production',
  APP_URL: 'https://taskflow.ejemplo.dev',
  FRONTEND_URL: 'https://taskflow.ejemplo.dev/',
  TRUST_PROXY: '1',
};

describe('validateEnv', () => {
  it('accepts a complete configuration', () => {
    expect(validateEnv(base)).toEqual({ errors: [], warnings: [] });
    expect(validateEnv(production)).toEqual({ errors: [], warnings: [] });
  });

  it('refuses missing, short, example or repeated JWT secrets, without repeating their values', () => {
    const { errors } = validateEnv({ ...base, JWT_ACCESS_SECRET: 'replace_with_64_random_bytes_hex', JWT_REFRESH_SECRET: 'corto' });

    expect(errors).toEqual([
      'JWT_ACCESS_SECRET still has the example value from .env.example: generate a new one.',
      'JWT_REFRESH_SECRET must be at least 32 characters long.',
    ]);
    expect(errors.join(' ')).not.toContain('corto');
    expect(validateEnv({ ...base, JWT_ACCESS_SECRET: ' ' }).errors).toEqual(['JWT_ACCESS_SECRET is required.']);
    expect(validateEnv({ ...base, JWT_REFRESH_SECRET: base.JWT_ACCESS_SECRET }).errors)
      .toEqual(['JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different.']);
  });

  it('refuses malformed values', () => {
    const { errors } = validateEnv({
      ...base,
      NODE_ENV: 'staging',
      PORT: 'tres mil',
      DATABASE_URL: 'localhost:5432',
      MONGO_URI: '',
      JWT_ACCESS_EXPIRES_IN: 'quince',
      FRONTEND_URL: 'http://localhost:4200/app',
      RATE_LIMIT_MAX: '0',
    });

    expect(errors).toEqual([
      'NODE_ENV must be development, production or test.',
      'PORT must be a port number (1-65535).',
      expect.stringMatching(/^DATABASE_URL must be a PostgreSQL connection URL/),
      expect.stringMatching(/^MONGO_URI must be a MongoDB connection URL/),
      'JWT_ACCESS_EXPIRES_IN must be a duration such as 15m or 7d.',
      'FRONTEND_URL must be an address with no path, such as https://taskflow.example.com.',
      'RATE_LIMIT_MAX must be a whole number greater than 0.',
    ]);
  });

  it('checks the settings of the daily jobs', () => {
    expect(validateEnv({ ...base, JOBS_ENABLED: 'false', JOBS_TIME_ZONE: 'America/Santiago', JOBS_HOUR: '0' }).errors).toEqual([]);

    const { errors } = validateEnv({ ...base, JOBS_ENABLED: 'quizás', JOBS_TIME_ZONE: 'Marte/Olimpo', JOBS_HOUR: '24' });

    expect(errors).toEqual([
      'JOBS_ENABLED must be true or false.',
      'JOBS_TIME_ZONE must be a time zone such as America/Santiago or UTC.',
      'JOBS_HOUR must be an hour of the day, from 0 to 23.',
    ]);
  });

  it('accepts the durations jsonwebtoken does', () => {
    for (const value of ['900', '15m', '7d', '2 days', '1.5h']) {
      expect(validateEnv({ ...base, JWT_REFRESH_EXPIRES_IN: value }).errors).toEqual([]);
    }
  });

  it('needs both credentials of an OAuth provider, or neither', () => {
    expect(validateEnv({ ...base, GOOGLE_CLIENT_ID: 'id' }).errors)
      .toEqual(['GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET go together: set both to offer that sign-in, or leave both empty.']);
    expect(validateEnv({ ...base, GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secreto' }).errors).toEqual([]);
  });

  it('warns when docker-compose would create a database with another password', () => {
    expect(validateEnv({ ...base, POSTGRES_PASSWORD: 'otra' }).warnings)
      .toEqual(['POSTGRES_PASSWORD differs from the password in DATABASE_URL: docker-compose creates the database with POSTGRES_PASSWORD.']);
  });

  it('in production, requires the public addresses and refuses the example passwords', () => {
    const { errors, warnings } = validateEnv({
      ...production,
      APP_URL: '',
      FRONTEND_URL: 'http://taskflow.ejemplo.dev',
      TRUST_PROXY: '',
      DATABASE_URL: 'postgresql://taskflow:change_me_in_production@db:5432/taskflow_db',
      POSTGRES_PASSWORD: 'change_me_in_production',
      SMTP_USER: 'your_gmail@gmail.com',
    });

    expect(errors).toEqual([
      'DATABASE_URL still has the example password from .env.example.',
      'POSTGRES_PASSWORD still has the example password from .env.example.',
      'APP_URL is required in production: the public address, such as https://taskflow.example.com.',
      'SMTP_USER has the example value from .env.example: no email would be sent.',
    ]);
    expect(warnings).toEqual([
      'FRONTEND_URL uses http in production: tokens and passwords would travel unencrypted.',
      'TRUST_PROXY is empty: behind a reverse proxy every user would share its IP, and its rate limits.',
    ]);
  });

  it('only warns about the example email account outside production', () => {
    expect(validateEnv({ ...base, SMTP_USER: 'your_gmail@gmail.com', SMTP_PASS: 'your_gmail_app_password' })).toEqual({
      errors: [],
      warnings: ['SMTP_USER, SMTP_PASS have the example values from .env.example: no email would be sent.'],
    });
  });

  it('warns about an SMTP server without credentials, unless it runs on this machine (Mailpit, a local relay)', () => {
    const noAccount = { ...base, SMTP_USER: '', SMTP_PASS: '' };
    const warning = 'SMTP_USER or SMTP_PASS is empty: verification and invitation emails will fail unless the SMTP server needs no sign-in.';

    expect(validateEnv({ ...noAccount, SMTP_HOST: 'smtp.gmail.com' }).warnings).toEqual([warning]);
    // Without SMTP_HOST, the default: smtp.gmail.com.
    expect(validateEnv(noAccount).warnings).toEqual([warning]);
    for (const host of ['127.0.0.1', 'localhost', '::1']) {
      expect(validateEnv({ ...noAccount, SMTP_HOST: host, SMTP_PORT: '1025' })).toEqual({ errors: [], warnings: [] });
    }
  });
});
