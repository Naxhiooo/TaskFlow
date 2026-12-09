/**
 * Validation and wiring of the auth, user and project routes (real routers and middlewares, controllers
 * mocked), the OAuth redirect handlers, and the upload middlewares.
 */
import http from 'http';
import os from 'os';
import path from 'path';
import { promises as fs } from 'fs';
import { AddressInfo } from 'net';
import express, { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/database.config';
import { authController } from '../controllers/auth.controller';
import { userController } from '../controllers/user.controller';
import { projectController } from '../controllers/project.controller';
import authRoutes, { oauthCallback, oauthError } from '../routes/auth.routes';
import { env } from '../config/env.config';
import userRoutes from '../routes/user.routes';
import projectRoutes from '../routes/project.routes';
import activityRoutes from '../routes/activity.routes';
import { activityController } from '../controllers/activity.controller';
import { avatarUpload, serveUploads } from '../config/upload.config';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
type MockReq = { body: unknown };
type MockRes = { status: (code: number) => { json: (body: unknown) => void } };

jest.mock('../config/database.config', () => ({ prisma: { projectMember: { findUnique: jest.fn() } } }));

jest.mock('../config/passport.config', () => ({
  __esModule: true,
  default: { authenticate: () => (_req: unknown, _res: unknown, next: () => void) => next() },
}));

jest.mock('../middlewares/auth.middleware', () => ({
  authenticate: (req: { auth?: unknown }, _res: unknown, next: () => void) => {
    req.auth = { sub: '66666666-6666-4666-8666-666666666666', email: 'user@test.dev' };
    next();
  },
}));

jest.mock('../controllers/auth.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return {
    authController: {
      register: ok(), login: ok(), refresh: ok(), logout: ok(), verifyEmail: ok(), me: ok(),
      resendVerification: ok(), forgotPassword: ok(), resetPassword: ok(),
    },
  };
});
jest.mock('../controllers/user.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return {
    userController: {
      getMe: ok(), updateMe: ok(), changePassword: ok(), getNotificationPreferences: ok(), updateNotificationPreferences: ok(),
      deleteMe: ok(),
    },
  };
});
jest.mock('../controllers/project.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return {
    projectController: {
      getAll: ok(), getById: ok(), create: ok(), update: ok(), delete: ok(), inviteMember: ok(), cancelInvitation: ok(), resendInvitation: ok(), removeMember: ok(),
      changeMemberRole: ok(), transferOwnership: ok(), leave: ok(), previewInvitation: ok(), restore: ok(), getArchived: ok(),
      acceptInvitation: ok(), declineInvitation: ok(), acceptInvitationById: ok(), declineInvitationById: ok(),
    },
  };
});
jest.mock('../controllers/activity.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return { activityController: { getByProject: ok(), exportCsv: ok() } };
});

const PROJECT = '11111111-1111-4111-8111-111111111111';

// ── Test server ────────────────────────────────────────────────────────
let server: http.Server;
let base = '';
let uploadsDir = '';

beforeAll(async () => {
  uploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'taskflow-uploads-'));
  await fs.writeFile(path.join(uploadsDir, 'avatar.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

  const app = express();
  app.use(express.json());
  app.use('/auth', authRoutes);
  app.use('/users', userRoutes);
  app.use('/projects', projectRoutes);
  app.use('/projects/:projectId/activity', activityRoutes);
  app.post('/upload', avatarUpload, (req: Request, res: Response) => { res.json({ file: !!req.file }); });
  app.use('/uploads', serveUploads(uploadsDir));
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err instanceof AppError ? err.statusCode : 500).json({ message: err.message });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await fs.rm(uploadsDir, { recursive: true, force: true });
});

type Reply = { status: number; headers: http.IncomingHttpHeaders };

const send = (method: string, route: string, body?: string, contentType = 'application/json') =>
  new Promise<Reply>((resolve, reject) => {
    const headers = body === undefined ? {} : { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body) };
    const req = http.request(base + route, { method, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
const json = (method: string, route: string, data: unknown) => send(method, route, JSON.stringify(data));

const multipart = (fields: Record<string, string>) => {
  const boundary = 'zzlimite';
  const body = Object.entries(fields)
    .map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
    .join('') + `--${boundary}--\r\n`;
  return { body, type: `multipart/form-data; boundary=${boundary}` };
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('account recovery routes', () => {
  it.each([
    ['/auth/forgot-password',     { email: 'no-es-un-correo' }],
    ['/auth/forgot-password',     { email: ['ana@test.dev'] }],
    ['/auth/resend-verification', {}],
    ['/auth/reset-password',      { token: 'abc', password: 'corta' }],
    ['/auth/reset-password',      { token: { $ne: '' }, password: 'unaClaveLarga' }],
  ])('POST %s refuses %j with 422', async (route, body) => {
    expect((await json('POST', route, body)).status).toBe(422);
  });

  it.each([
    ['/auth/forgot-password',     { email: 'Ana@Test.dev' },                       'forgotPassword'],
    ['/auth/resend-verification', { email: 'ana@test.dev' },                       'resendVerification'],
    ['/auth/reset-password',      { token: 'abc', password: 'unaClaveLarga' },     'resetPassword'],
  ] as const)('POST %s lets a valid body through', async (route, body, handler) => {
    expect((await json('POST', route, body)).status).toBe(200);
    expect(authController[handler]).toHaveBeenCalled();
  });
});

describe('auth routes', () => {
  it('verify-email needs the password as well as the token', async () => {
    const res = await json('POST', '/auth/verify-email', { token: 'abc' });

    expect(res.status).toBe(422);
    expect(authController.verifyEmail).not.toHaveBeenCalled();
  });

  it('register refuses a name with line breaks', async () => {
    const res = await json('POST', '/auth/register', { name: 'Ana\nAceptar: https://evil.example', email: 'ana@test.dev', password: '12345678' });

    expect(res.status).toBe(422);
    expect(authController.register).not.toHaveBeenCalled();
  });
});

describe('OAuth redirects', () => {
  const redirectOf = (run: (res: Response) => void) => {
    const redirect = jest.fn();
    run({ redirect } as unknown as Response);
    return redirect.mock.calls[0][0] as string;
  };

  it('sends the tokens in the URL fragment, never in the query string', () => {
    const url = redirectOf((res) => oauthCallback({ user: { tokens: { accessToken: 'acc.tok', refreshToken: 'ref.tok' } } } as Request, res));

    expect(url).toMatch(/\/auth\/callback#accessToken=acc\.tok&refreshToken=ref\.tok$/);
    expect(url).not.toContain('?');
  });

  it('tells the SPA when the provider has not verified the address', () => {
    const url = redirectOf((res) => oauthError(new AppError('no verificado', 403), {} as Request, res, jest.fn()));
    const other = redirectOf((res) => oauthError(new Error('boom'), {} as Request, res, jest.fn()));

    expect(url).toMatch(/\/auth\/callback#error=unverified_email$/);
    expect(other).toMatch(/\/auth\/callback#error=oauth_failed$/);
  });
});

describe('OAuth providers', () => {
  // Whether each provider has credentials comes from the environment; the tests set it.
  const google = env.oauth.google as { enabled: boolean };
  const github = env.oauth.github as { enabled: boolean };
  const saved = { google: google.enabled, github: github.enabled };
  afterEach(() => { google.enabled = saved.google; github.enabled = saved.github; });

  it('GET /auth/providers says which sign-ins are configured', async () => {
    google.enabled = true;
    github.enabled = false;

    const res = await fetch(`${base}/auth/providers`);

    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: unknown }).data).toEqual({ google: true, github: false });
  });

  it.each([['/auth/github'], ['/auth/github/callback']])('%s sends the browser back to the app when GitHub is not configured', async (route) => {
    github.enabled = false;

    const res = await fetch(base + route, { redirect: 'manual' });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/\/auth\/callback#error=oauth_unavailable$/);
  });

  it('lets a configured provider through to passport', async () => {
    google.enabled = true;

    // passport is mocked to call next(), and nothing else answers that route.
    const res = await fetch(`${base}/auth/google`, { redirect: 'manual' });

    expect(res.status).toBe(404);
    expect(res.headers.get('location')).toBeNull();
  });
});

describe('user routes', () => {
  it.each([['x'.repeat(101)], ['Ana\nOtra línea']])('PATCH /users/me refuses the name %j', async (name) => {
    const res = await json('PATCH', '/users/me', { name });

    expect(res.status).toBe(422);
    expect(userController.updateMe).not.toHaveBeenCalled();
  });

  it('PATCH /users/me accepts a normal name', async () => {
    const res = await json('PATCH', '/users/me', { name: 'Ana Pérez' });

    expect(res.status).toBe(200);
  });

  it.each([
    [{ types: [{ type: 'project.invited', inApp: false }] }],
    [{ types: [{ type: 'task.due', inApp: 'false' }] }],
    [{ types: [{ type: 'task.due', inApp: true, email: 'sí' }] }],
    [{ mutedProjectIds: ['no-es-un-id'] }],
    [{ types: [], extra: true }],
  ])('PUT /users/me/notification-preferences refuses %j', async (body) => {
    const res = await json('PUT', '/users/me/notification-preferences', body);

    expect(res.status).toBe(422);
    expect(userController.updateNotificationPreferences).not.toHaveBeenCalled();
  });

  it('PUT /users/me/notification-preferences accepts the settings of the profile', async () => {
    const res = await json('PUT', '/users/me/notification-preferences', {
      types: [{ type: 'task.due', inApp: false, email: true }, { type: 'comment.created', inApp: true, email: null }],
      mutedProjectIds: [PROJECT],
    });

    expect(res.status).toBe(200);
  });

  it.each([[{}], [{ currentPassword: 'actual', newPassword: 'corta' }]])('PATCH /users/me/password refuses %j', async (body) => {
    const res = await json('PATCH', '/users/me/password', body);

    expect(res.status).toBe(422);
    expect(userController.changePassword).not.toHaveBeenCalled();
  });

  it.each([[{ password: 'clave', userId: 'otro' }], [{ password: 123 }], [{ email: ['ana@test.dev'] }], [{ password: 'x'.repeat(201) }]])(
    'DELETE /users/me refuses %j',
    async (body) => {
      const res = await json('DELETE', '/users/me', body);

      expect(res.status).toBe(422);
      expect(userController.deleteMe).not.toHaveBeenCalled();
    },
  );

  it.each([[{ password: 'mi clave' }], [{ email: 'ana@test.dev' }]])('DELETE /users/me passes %j on to be checked', async (body) => {
    const res = await json('DELETE', '/users/me', body);

    expect(res.status).toBe(200);
  });
});

describe('project routes', () => {
  beforeEach(() => (prisma.projectMember.findUnique as jest.Mock).mockResolvedValue({ role: 'ADMIN' }));

  it('refuses to invite as OWNER', async () => {
    const res = await json('POST', `/projects/${PROJECT}/members`, { email: 'nueva@test.dev', role: 'OWNER' });

    expect(res.status).toBe(422);
    expect(projectController.inviteMember).not.toHaveBeenCalled();
  });

  it('lets the service decide on ADMIN invitations', async () => {
    const res = await json('POST', `/projects/${PROJECT}/members`, { email: 'nueva@test.dev', role: 'ADMIN' });

    expect(res.status).toBe(200);
    expect(projectController.inviteMember).toHaveBeenCalled();
  });

  it('lets only the owner change roles or hand the project over, and only to MEMBER or ADMIN', async () => {
    expect((await json('PATCH', `/projects/${PROJECT}/members/${PROJECT}`, { role: 'ADMIN' })).status).toBe(403);
    expect((await json('POST', `/projects/${PROJECT}/transfer`, { userId: PROJECT })).status).toBe(403);

    (prisma.projectMember.findUnique as jest.Mock).mockResolvedValue({ role: 'OWNER' });
    expect((await json('PATCH', `/projects/${PROJECT}/members/${PROJECT}`, { role: 'OWNER' })).status).toBe(422);
    expect((await json('PATCH', `/projects/${PROJECT}/members/${PROJECT}`, { role: 'ADMIN', userId: 'x' })).status).toBe(422);
    expect((await json('PATCH', `/projects/${PROJECT}/members/${PROJECT}`, { role: 'ADMIN' })).status).toBe(200);
    expect((await json('POST', `/projects/${PROJECT}/transfer`, { userId: 'not-an-id' })).status).toBe(422);
    expect((await json('POST', `/projects/${PROJECT}/transfer`, { userId: PROJECT })).status).toBe(200);
  });

  it('lets any member leave', async () => {
    (prisma.projectMember.findUnique as jest.Mock).mockResolvedValue({ role: 'MEMBER' });

    expect((await send('POST', `/projects/${PROJECT}/leave`)).status).toBe(200);
  });

  it('refuses a project name with line breaks', async () => {
    const res = await json('POST', '/projects', { name: 'Web\n<a href="https://evil.example">' });

    expect(res.status).toBe(422);
  });
});

describe('activity routes', () => {
  beforeEach(() => (prisma.projectMember.findUnique as jest.Mock).mockResolvedValue({ role: 'MEMBER' }));

  it('reads the history of one task when asked, by its ID only', async () => {
    expect((await send('GET', `/projects/${PROJECT}/activity`)).status).toBe(200);
    expect((await send('GET', `/projects/${PROJECT}/activity?entityId=${PROJECT}`)).status).toBe(200);
    expect(activityController.getByProject).toHaveBeenCalledTimes(2);

    expect((await send('GET', `/projects/${PROJECT}/activity?entityId=x`)).status).toBe(422);
    expect((await send('GET', `/projects/${PROJECT}/activity?entityId=${PROJECT}&entityId=${PROJECT}`)).status).toBe(422);
    expect(activityController.getByProject).toHaveBeenCalledTimes(2);
  });
});

describe('avatar upload middleware', () => {
  it('answers 400, not 500, to a multipart body without a boundary', async () => {
    const res = await send('POST', '/upload', 'x', 'multipart/form-data');

    expect(res.status).toBe(400);
  });

  it('refuses more fields than the profile form sends', async () => {
    const { body, type } = multipart({ a: '1', b: '2', c: '3' });

    const res = await send('POST', '/upload', body, type);

    expect(res.status).toBe(400);
  });
});

describe('serveUploads', () => {
  it('serves stored files with a policy that blocks scripts, and nosniff', async () => {
    const res = await send('GET', '/uploads/avatar.png');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
