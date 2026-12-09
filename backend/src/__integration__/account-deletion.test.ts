/**
 * Deleting one's own account, end to end: the real API against a real PostgreSQL database. Only the activity log
 * (MongoDB) and email are replaced. Needs TEST_DATABASE_URL.
 */
import http from 'http';
import { AddressInfo } from 'net';
import { Role } from '@prisma/client';
import app from '../app';
import { prisma } from '../config/database.config';
import { signAccessToken } from '../utils/jwt.utils';
import { hashPassword } from '../utils/hash.utils';
import { deletedAccountEmail } from '../utils/deleted-account.utils';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/activity.repository', () => ({
  activityRepository: {
    create:                jest.fn().mockResolvedValue(undefined),
    findByProject:         jest.fn().mockResolvedValue([]),
    countByProject:        jest.fn().mockResolvedValue(0),
    completedTaskIdsSince: jest.fn().mockResolvedValue([]),
    taskFlowSince:         jest.fn().mockResolvedValue([]),
    deleteForProject:      jest.fn().mockResolvedValue({ deletedCount: 0 }),
    projectsOf:            jest.fn().mockResolvedValue([]),
    forgetUser:            jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock('../services/email.service', () => ({
  ...jest.requireActual('../services/email.service'),
  emailService: {
    sendInvitationEmail:    jest.fn().mockResolvedValue(undefined),
    sendVerificationEmail:  jest.fn().mockResolvedValue(undefined),
    sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
    sendAccountExistsEmail: jest.fn().mockResolvedValue(undefined),
    sendDueDigest:          jest.fn().mockResolvedValue(undefined),
  },
}));

// ── Data ───────────────────────────────────────────────────────────────
const runs = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const TAG = `zz-del-${Date.now()}`;
const PASSWORD = 'Una-clave-larga-1';

type Who = 'owner' | 'leaver' | 'social';
const users = {} as Record<Who, { id: string; email: string; token: string }>;
const ids: Record<string, string> = {};

let server: http.Server;
let base = '';

const call = async (who: Who, method: string, route: string, body?: unknown) => {
  const res = await fetch(`${base}/api/v1${route}`, {
    method,
    headers: { Authorization: `Bearer ${users[who].token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as { message?: string } | null };
};

runs('deleting one\'s own account, end to end', () => {
  beforeAll(async () => {
    const hash = await hashPassword(PASSWORD);
    for (const who of ['owner', 'leaver', 'social'] as Who[]) {
      const email = `${TAG}-${who}@example.test`;
      const user = await prisma.user.create({
        data: { name: `ZZ ${who}`, email, emailVerified: true, passwordHash: who === 'social' ? null : hash,
          ...(who === 'social' && { provider: 'GITHUB', providerId: `${TAG}-gh` }) },
      });
      users[who] = { id: user.id, email, token: signAccessToken({ sub: user.id, email }) };
    }

    const project = async (name: string, members: Array<[Who, Role]>) => (await prisma.project.create({
      data: { name, slug: `${TAG}-${name}`, members: { create: members.map(([who, role]) => ({ userId: users[who].id, role })) } },
    })).id;
    ids.shared = await project('compartido', [['owner', Role.OWNER], ['leaver', Role.ADMIN], ['social', Role.MEMBER]]);
    ids.own    = await project('propio', [['leaver', Role.OWNER]]);
    ids.other  = await project('otro', [['owner', Role.OWNER]]);

    const task = await prisma.task.create({
      data: {
        title: 'Escrita por quien se va', projectId: ids.shared, creatorId: users.leaver.id,
        assignees: { create: [{ userId: users.leaver.id }, { userId: users.owner.id }] },
      },
    });
    ids.task = task.id;
    ids.comment = (await prisma.comment.create({ data: { taskId: task.id, authorId: users.leaver.id, content: 'Mi comentario' } })).id;

    await prisma.notification.create({ data: { userId: users.leaver.id, type: 'task.assigned', title: 'Aviso', body: 'Para quien se va' } });
    await prisma.refreshToken.create({ data: { userId: users.leaver.id, token: `${TAG}-refresh`, expiresAt: new Date(Date.now() + 86_400_000) } });
    await prisma.notificationPreference.create({ data: { userId: users.leaver.id, type: 'task.due', inApp: false } });
    ids.invitation = (await prisma.projectInvitation.create({
      data: { token: `${TAG}-inv`, projectId: ids.other, email: users.leaver.email, expiresAt: new Date(Date.now() + 86_400_000) },
    })).id;

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.project.deleteMany({ where: { slug: { startsWith: TAG } } });
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: Object.values(users).map((u) => u.id) } }, { email: { startsWith: TAG } }] } });
    await prisma.$disconnect();
  });

  it('with a wrong password: 400, and nothing changes', async () => {
    const res = await call('leaver', 'DELETE', '/users/me', { password: 'otra' });

    expect(res.status).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: users.leaver.id } }))?.email).toBe(users.leaver.email);
  });

  it('while owning a project that is not deleted: 409 naming it, and nothing changes', async () => {
    const res = await call('leaver', 'DELETE', '/users/me', { password: PASSWORD });

    expect(res.status).toBe(409);
    expect(res.body?.message).toContain('«propio»');
    expect(await prisma.projectMember.count({ where: { userId: users.leaver.id } })).toBe(2);
    expect(await prisma.taskAssignee.count({ where: { userId: users.leaver.id } })).toBe(1);
  });

  it('once that project is deleted: the account goes, and what it wrote stays, signed «Usuario eliminado»', async () => {
    await prisma.project.update({ where: { id: ids.own }, data: { archivedAt: new Date() } });

    const res = await call('leaver', 'DELETE', '/users/me', { password: PASSWORD });

    expect(res.status).toBe(200);
    const row = await prisma.user.findUnique({ where: { id: users.leaver.id } });
    expect(row).toMatchObject({
      name: 'Usuario eliminado', email: deletedAccountEmail(users.leaver.id), passwordHash: null, avatarUrl: null,
      providerId: null, emailVerified: false,
    });
    expect(await prisma.projectMember.count({ where: { userId: users.leaver.id } })).toBe(0);
    expect(await prisma.taskAssignee.findMany({ where: { taskId: ids.task }, select: { userId: true } })).toEqual([{ userId: users.owner.id }]);
    for (const count of [
      prisma.notification.count({ where: { userId: users.leaver.id } }),
      prisma.refreshToken.count({ where: { userId: users.leaver.id } }),
      prisma.notificationPreference.count({ where: { userId: users.leaver.id } }),
    ]) expect(await count).toBe(0);
    expect((await prisma.projectInvitation.findUnique({ where: { id: ids.invitation } }))?.status).toBe('DECLINED');

    // What the others see: the task and the comment, by «Usuario eliminado».
    const comments = await call('owner', 'GET', `/projects/${ids.shared}/tasks/${ids.task}/comments`);
    expect(comments.status).toBe(200);
    expect(JSON.stringify(comments.body)).toContain('Usuario eliminado');
    expect((await prisma.task.findUnique({ where: { id: ids.task } }))?.creatorId).toBe(users.leaver.id);
  });

  it('afterwards its token finds no account, and its address is free to sign up again', async () => {
    expect((await call('leaver', 'GET', '/users/me')).status).toBe(404);
    expect((await call('leaver', 'PATCH', '/users/me', { name: 'Vuelvo' })).status).toBe(404);
    expect((await call('leaver', 'DELETE', '/users/me', { password: PASSWORD })).status).toBe(404);

    const again = await fetch(`${base}/api/v1/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Otra vez', email: users.leaver.email, password: PASSWORD }),
    });
    expect(again.status).toBe(201);
    const fresh = await prisma.user.findUnique({ where: { email: users.leaver.email } });
    expect(fresh?.id).not.toBe(users.leaver.id);
  });

  it('an account without a password confirms with its address, in any capitals', async () => {
    expect((await call('social', 'DELETE', '/users/me', { email: 'otra@example.test' })).status).toBe(400);

    const res = await call('social', 'DELETE', '/users/me', { email: ` ${users.social.email.toUpperCase()} ` });

    expect(res.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: users.social.id } })).toMatchObject({ name: 'Usuario eliminado', provider: 'LOCAL', providerId: null });
  });
});
