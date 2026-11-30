/**
 * The rate limits, with the real middleware on a small app: counters per signed-in user, the app's page
 * instead of JSON for the OAuth navigations, and the health check never counted.
 */
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';

// The limits are read when the module loads: small ones, to reach them at once.
process.env.RATE_LIMIT_MAX = '1';
process.env.AUTH_RATE_LIMIT_MAX = '2';
process.env.LOGIN_IP_RATE_LIMIT_MAX = '3';

/* eslint-disable @typescript-eslint/no-require-imports */
const { globalRateLimit, loginIpRateLimit, loginRateLimit, rateLimitKey, isOAuthNavigation } =
  require('../middlewares/rate-limit.middleware') as typeof import('../middlewares/rate-limit.middleware');
const { signAccessToken } = require('../utils/jwt.utils') as typeof import('../utils/jwt.utils');
/* eslint-enable @typescript-eslint/no-require-imports */

const requestWith = (authorization?: string) =>
  ({ headers: authorization ? { authorization } : {}, ip: '203.0.113.7' }) as never;

describe('rateLimitKey', () => {
  it('counts a signed-in user by the user, wherever the request comes from', () => {
    const token = signAccessToken({ sub: 'user-1', email: 'a@test.dev' });
    expect(rateLimitKey(requestWith(`Bearer ${token}`))).toBe('user:user-1');
  });

  it('counts by IP without a token, or with one that is not ours', () => {
    expect(rateLimitKey(requestWith())).toBe('ip:203.0.113.7');
    expect(rateLimitKey(requestWith('Bearer forged.token.value'))).toBe('ip:203.0.113.7');
  });
});

describe('isOAuthNavigation', () => {
  it.each([
    ['/api/v1/auth/github', true],
    ['/api/v1/auth/google/callback', true],
    ['/api/v1/auth/login', false],
    ['/api/v1/projects', false],
  ])('%s → %p', (path, expected) => {
    expect(isOAuthNavigation(path)).toBe(expected);
  });
});

describe('globalRateLimit', () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    const app = express();
    app.use(globalRateLimit);
    app.get('*', (_req, res) => { res.json({ ok: true }); });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => { server.close(() => resolve()); }));

  it('answers 429 in Spanish once the quota is used, sends OAuth navigations back to the app, and skips the health check', async () => {
    expect((await fetch(`${base}/api/v1/projects`)).status).toBe(200);

    const limited = await fetch(`${base}/api/v1/projects`);
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { message: string }).message).toMatch(/Demasiadas solicitudes/);

    const oauth = await fetch(`${base}/api/v1/auth/github`, { redirect: 'manual' });
    expect(oauth.status).toBe(302);
    expect(oauth.headers.get('location')).toMatch(/\/auth\/callback#error=rate_limited$/);

    expect((await fetch(`${base}/api/v1/health`)).status).toBe(200);

    // Another user's quota is untouched.
    const token = signAccessToken({ sub: 'user-2', email: 'b@test.dev' });
    expect((await fetch(`${base}/api/v1/projects`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
  });
});

describe('login limits', () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    // Signs in with the password "bien"; anything else fails.
    app.post('/login', loginIpRateLimit, loginRateLimit, (req, res) => {
      res.status(req.body.password === 'bien' ? 200 : 401).json({});
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => { server.close(() => resolve()); }));

  const attempt = async (email: string, password: string) => {
    const res = await fetch(`${base}/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    return { status: res.status, message: ((await res.json()) as { message?: string }).message ?? '' };
  };

  it('counts only failures, per address and IP, and caps the failures of one IP across addresses', async () => {
    for (let i = 0; i < 4; i++) expect((await attempt('ana@test.dev', 'bien')).status).toBe(200);

    expect((await attempt('ana@test.dev', 'mal')).status).toBe(401);
    expect((await attempt('ana@test.dev', 'mal')).status).toBe(401);
    const sameAddress = await attempt('Ana@Test.dev ', 'mal');
    expect(sameAddress.status).toBe(429);
    expect(sameAddress.message).not.toMatch(/esta red/);

    const otherAddress = await attempt('otra@test.dev', 'mal');
    expect(otherAddress.status).toBe(429);
    expect(otherAddress.message).toMatch(/desde esta red/);
  });
});
