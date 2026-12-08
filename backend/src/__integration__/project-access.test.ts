/**
 * Who can reach what, end to end: the real API (routes, access middlewares, services and repositories) against a
 * real PostgreSQL database. Only the activity log (MongoDB) and email are replaced. Needs TEST_DATABASE_URL.
 */
import http from 'http';
import { AddressInfo } from 'net';
import { Role } from '@prisma/client';
import app from '../app';
import { prisma } from '../config/database.config';
import { signAccessToken } from '../utils/jwt.utils';
import { emailService } from '../services/email.service';
import { hashPassword } from '../utils/hash.utils';
import { invitationRepository } from '../repositories/invitation.repository';
import { purgeArchived } from '../jobs/purge-archived.job';
import { sendDueReminders } from '../jobs/due-reminders.job';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/activity.repository', () => ({
  activityRepository: {
    create:                jest.fn().mockResolvedValue(undefined),
    findByProject:         jest.fn().mockResolvedValue([]),
    countByProject:        jest.fn().mockResolvedValue(0),
    completedTaskIdsSince: jest.fn().mockResolvedValue([]),
    taskFlowSince:         jest.fn().mockResolvedValue([]),
    deleteForProject:      jest.fn().mockResolvedValue({ deletedCount: 0 }),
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

// ── Data: three projects and the people in them ────────────────────────
const runs = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const TAG = `zz-int-${Date.now()}`;

type Who = 'owner' | 'admin' | 'member' | 'extra' | 'outsider' | 'stranger';
const PEOPLE: Who[] = ['owner', 'admin', 'member', 'extra', 'outsider', 'stranger'];
const users = {} as Record<Who, { id: string; email: string; token: string }>;
const ids: Record<string, string> = {};

// it.each passes the body only in the rows that have one: a rest parameter, because a third declared one
// would make Jest wait for a done() callback in the rows without it.

/** A path with :names replaced by the IDs created for the tests (they exist only once the data is in). */
const path = (template: string) => template.replace(/:(\w+)/g, (_, key: string) => ids[key] ?? `:${key}`);

let server: http.Server;
let base = '';

const call = async (who: Who | null, method: string, template: string, body?: unknown): Promise<number> => {
  const headers: Record<string, string> = {};
  if (who) headers['Authorization'] = `Bearer ${users[who].token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}/api/v1${path(template)}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  await res.arrayBuffer();
  return res.status;
};

const OK = [200, 201, 204];

runs('project access, end to end', () => {
  beforeAll(async () => {
    for (const who of PEOPLE) {
      const email = `${TAG}-${who}@example.test`;
      const user = await prisma.user.create({ data: { name: `ZZ ${who}`, email, emailVerified: true } });
      users[who] = { id: user.id, email, token: signAccessToken({ sub: user.id, email }) };
      ids[`${who}Id`] = user.id;
    }

    const project = async (name: string, members: Array<[Who, Role]>) => (await prisma.project.create({
      data: { name, slug: `${TAG}-${name}`, members: { create: members.map(([who, role]) => ({ userId: users[who].id, role })) } },
    })).id;
    ids.projectA = await project('a', [['owner', Role.OWNER], ['admin', Role.ADMIN], ['member', Role.MEMBER], ['extra', Role.MEMBER]]);
    ids.projectB = await project('b', [['stranger', Role.OWNER]]);
    ids.projectC = await project('c', [['owner', Role.OWNER], ['admin', Role.ADMIN]]);
    // For roles, ownership and leaving: 'extra' is an ADMIN here.
    ids.projectD = await project('d', [['owner', Role.OWNER], ['admin', Role.ADMIN], ['member', Role.MEMBER], ['extra', Role.ADMIN]]);

    const task = async (projectId: string, creator: Who, title: string) =>
      (await prisma.task.create({ data: { title, projectId, creatorId: users[creator].id } })).id;
    ids.ownerTask  = await task(ids.projectA, 'owner', 'Del dueño');
    ids.memberTask = await task(ids.projectA, 'member', 'Del miembro');
    ids.taskB      = await task(ids.projectB, 'stranger', 'De otro proyecto');

    ids.labelA = (await prisma.label.create({ data: { projectId: ids.projectA, name: 'A', color: '#111111' } })).id;
    ids.labelB = (await prisma.label.create({ data: { projectId: ids.projectB, name: 'B', color: '#222222' } })).id;
    ids.commentA = (await prisma.comment.create({ data: { taskId: ids.ownerTask, authorId: users.owner.id, content: 'Del dueño' } })).id;
    ids.commentB = (await prisma.comment.create({ data: { taskId: ids.taskB, authorId: users.stranger.id, content: 'Ajeno' } })).id;

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.project.deleteMany({ where: { slug: { startsWith: TAG } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: TAG } } });
    await prisma.$disconnect();
  });

  it('without a session, the routes of a project answer 401', async () => {
    expect(await call(null, 'GET', '/projects/:projectA')).toBe(401);
    expect(await call(null, 'GET', '/projects/:projectA/tasks')).toBe(401);
  });

  describe('someone outside the project', () => {
    it.each([
      ['GET',    '/projects/:projectA'],
      ['PUT',    '/projects/:projectA', { name: 'Robado' }],
      ['DELETE', '/projects/:projectA'],
      ['GET',    '/projects/:projectA/tasks'],
      ['POST',   '/projects/:projectA/tasks', { title: 'Intrusa' }],
      ['GET',    '/projects/:projectA/tasks/:ownerTask'],
      ['PUT',    '/projects/:projectA/tasks/:ownerTask', { title: 'Cambiada' }],
      ['DELETE', '/projects/:projectA/tasks/:ownerTask'],
      ['GET',    '/projects/:projectA/tasks/:ownerTask/comments'],
      ['POST',   '/projects/:projectA/tasks/:ownerTask/comments', { content: 'Hola' }],
      ['GET',    '/projects/:projectA/labels'],
      ['POST',   '/projects/:projectA/labels', { name: 'X', color: '#123456' }],
      ['POST',   '/projects/:projectA/labels/:labelA/tasks/:ownerTask'],
      ['GET',    '/projects/:projectA/stats'],
      ['GET',    '/projects/:projectA/activity'],
      ['GET',    '/projects/:projectA/activity/export'],
      ['POST',   '/projects/:projectA/members', { email: 'nadie@example.test' }],
      ['DELETE', '/projects/:projectA/members/:memberId'],
    ])('gets 403: %s %s', async (method, template, ...body: unknown[]) => {
      expect(await call('outsider', method, template, body[0])).toBe(403);
    });

    it('changed nothing', async () => {
      expect((await prisma.project.findUnique({ where: { id: ids.projectA } }))?.name).toBe('a');
      expect((await prisma.task.findUnique({ where: { id: ids.ownerTask } }))?.title).toBe('Del dueño');
      expect(await prisma.task.count({ where: { projectId: ids.projectA } })).toBe(2);
      expect(await prisma.label.count({ where: { projectId: ids.projectA } })).toBe(1);
      expect(await prisma.projectMember.count({ where: { projectId: ids.projectA } })).toBe(4);
    });
  });

  describe('a resource of another project, through this project\'s URL', () => {
    it.each([
      ['GET',    '/projects/:projectA/tasks/:taskB'],
      ['PUT',    '/projects/:projectA/tasks/:taskB', { title: 'Cambiada' }],
      ['DELETE', '/projects/:projectA/tasks/:taskB'],
      ['GET',    '/projects/:projectA/tasks/:taskB/comments'],
      ['POST',   '/projects/:projectA/tasks/:taskB/comments', { content: 'Hola' }],
      ['PUT',    '/projects/:projectA/tasks/:ownerTask/comments/:commentB', { content: 'Cambiado' }],
      ['DELETE', '/projects/:projectA/tasks/:ownerTask/comments/:commentB'],
      ['PATCH',  '/projects/:projectA/labels/:labelB', { name: 'Robada', color: '#000000' }],
      ['DELETE', '/projects/:projectA/labels/:labelB'],
      ['POST',   '/projects/:projectA/labels/:labelB/tasks/:ownerTask'],
      ['POST',   '/projects/:projectA/labels/:labelA/tasks/:taskB'],
    ])('answers 404, even to the owner: %s %s', async (method, template, ...body: unknown[]) => {
      expect(await call('owner', method, template, body[0])).toBe(404);
    });

    it('was left untouched', async () => {
      expect((await prisma.task.findUnique({ where: { id: ids.taskB } }))?.title).toBe('De otro proyecto');
      expect((await prisma.comment.findUnique({ where: { id: ids.commentB } }))?.content).toBe('Ajeno');
      expect((await prisma.label.findUnique({ where: { id: ids.labelB } }))?.name).toBe('B');
      expect(await prisma.taskLabel.count({ where: { taskId: { in: [ids.ownerTask, ids.taskB] } } })).toBe(0);
    });
  });

  describe('a MEMBER', () => {
    it.each([
      ['PUT',    '/projects/:projectA', { name: 'Cambiado' }],
      ['DELETE', '/projects/:projectA'],
      ['POST',   '/projects/:projectA/members', { email: `${TAG}-outsider@example.test` }],
      ['DELETE', '/projects/:projectA/members/:extraId'],
      ['PUT',    '/projects/:projectA/tasks/:ownerTask', { title: 'Cambiada' }],
      ['DELETE', '/projects/:projectA/tasks/:ownerTask'],
      ['POST',   '/projects/:projectA/labels/:labelA/tasks/:ownerTask'],
      ['PUT',    '/projects/:projectA/tasks/:ownerTask/comments/:commentA', { content: 'Cambiado' }],
      ['DELETE', '/projects/:projectA/tasks/:ownerTask/comments/:commentA'],
    ])('gets 403: %s %s', async (method, template, ...body: unknown[]) => {
      expect(await call('member', method, template, body[0])).toBe(403);
    });

    it.each([
      ['GET',  '/projects/:projectA'],
      ['GET',  '/projects/:projectA/tasks'],
      ['PUT',  '/projects/:projectA/tasks/:memberTask', { title: 'Del miembro, editada' }],
      ['POST', '/projects/:projectA/labels/:labelA/tasks/:memberTask'],
      ['POST', '/projects/:projectA/tasks/:ownerTask/comments', { content: 'Opino' }],
      ['GET',  '/projects/:projectA/stats'],
    ])('can: %s %s', async (method, template, ...body: unknown[]) => {
      expect(OK).toContain(await call('member', method, template, body[0]));
    });

    it('cannot move a task to another project nor sign it as someone else', async () => {
      const status = await call('member', 'POST', '/projects/:projectA/tasks', {
        title: `${TAG} con trampa`, projectId: ids.projectB, creatorId: users.stranger.id,
      });
      const task = await prisma.task.findFirst({ where: { title: `${TAG} con trampa` } });

      expect(status).toBe(201);
      expect(task).toMatchObject({ projectId: ids.projectA, creatorId: users.member.id });
    });
  });

  describe('an ADMIN', () => {
    it.each([
      ['DELETE', '/projects/:projectA'],
      ['POST',   '/projects/:projectA/members', { email: `${TAG}-outsider@example.test`, role: 'ADMIN' }],
    ])('gets 403: %s %s', async (method, template, ...body: unknown[]) => {
      expect(await call('admin', method, template, body[0])).toBe(403);
    });

    it('cannot remove the owner', async () => {
      expect(await call('admin', 'DELETE', '/projects/:projectA/members/:ownerId')).toBe(400);
    });

    it.each([
      ['PUT',    '/projects/:projectA', { name: 'A renombrado' }],
      ['PUT',    '/projects/:projectA/tasks/:ownerTask', { priority: 'HIGH' }],
      ['POST',   '/projects/:projectA/members', { email: `${TAG}-outsider@example.test` }],
      ['DELETE', '/projects/:projectA/members/:extraId'],
    ])('can: %s %s', async (method, template, ...body: unknown[]) => {
      expect(OK).toContain(await call('admin', method, template, body[0]));
    });

    it('cannot change a project body beyond its name and description', async () => {
      expect(await call('admin', 'PUT', '/projects/:projectA', { name: 'B', slug: 'robado' })).toBe(422);
      expect(await call('admin', 'PUT', '/projects/:projectA', { members: { create: [{ userId: users.outsider.id, role: 'OWNER' }] } })).toBe(422);
      expect(await prisma.projectMember.count({ where: { projectId: ids.projectA, userId: users.outsider.id } })).toBe(0);
    });
  });

  describe('the permission table', () => {
    it.each([
      ['PATCH',  '/projects/:projectA/labels/:labelA', { name: 'Renombrada', color: '#000000' }],
      ['DELETE', '/projects/:projectA/labels/:labelA'],
      ['PATCH',  '/projects/:projectD/members/:extraId', { role: 'MEMBER' }],
    ])('a MEMBER gets 403: %s %s', async (method, template, ...body: unknown[]) => {
      expect(await call('member', method, template, body[0])).toBe(403);
    });

    it('a MEMBER cannot hand the project over', async () => {
      expect(await call('member', 'POST', '/projects/:projectD/transfer', { userId: users.member.id })).toBe(403);
    });

    it('a MEMBER creates labels', async () => {
      expect(await call('member', 'POST', '/projects/:projectA/labels', { name: `${TAG} nueva`, color: '#123456' })).toBe(201);
    });

    it('an ADMIN renames labels, but neither changes roles, nor removes another ADMIN, nor hands the project over', async () => {
      expect(await call('admin', 'PATCH', '/projects/:projectA/labels/:labelA', { name: 'A', color: '#111111' })).toBe(200);
      expect(await call('admin', 'PATCH', '/projects/:projectD/members/:memberId', { role: 'ADMIN' })).toBe(403);
      expect(await call('admin', 'DELETE', '/projects/:projectD/members/:extraId')).toBe(403);
      expect(await call('admin', 'POST', '/projects/:projectD/transfer', { userId: users.member.id })).toBe(403);
      expect((await prisma.projectMember.findMany({ where: { projectId: ids.projectD }, orderBy: { role: 'asc' } })).map((m) => m.role).sort())
        .toEqual(['ADMIN', 'ADMIN', 'MEMBER', 'OWNER']);
    });

    it('a MEMBER cannot delete someone else\'s comment; an ADMIN can', async () => {
      const comment = await prisma.comment.create({ data: { taskId: ids.ownerTask, authorId: users.owner.id, content: 'Para moderar' } });
      const route = `/projects/:projectA/tasks/:ownerTask/comments/${comment.id}`;

      expect(await call('member', 'DELETE', route)).toBe(403);
      expect(await call('admin', 'DELETE', route)).toBe(200);
      expect(await prisma.comment.findUnique({ where: { id: comment.id } })).toBeNull();
    });
  });

  describe('roles, ownership and leaving', () => {
    const roleIn = async (who: Who) =>
      (await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: ids.projectD, userId: users[who].id } } }))?.role;

    it('the owner makes a MEMBER an ADMIN, and removes an ADMIN', async () => {
      expect(await call('owner', 'PATCH', '/projects/:projectD/members/:memberId', { role: 'ADMIN' })).toBe(200);
      expect(await roleIn('member')).toBe('ADMIN');
      expect(await call('owner', 'PATCH', '/projects/:projectD/members/:memberId', { role: 'MEMBER' })).toBe(200);
      expect(await call('owner', 'DELETE', '/projects/:projectD/members/:extraId')).toBe(200);
      expect(await roleIn('extra')).toBeUndefined();
    });

    it('the owner cannot leave, hands the project over, stays as ADMIN and can then leave', async () => {
      expect(await call('owner', 'POST', '/projects/:projectD/leave')).toBe(400);

      expect(await call('owner', 'POST', '/projects/:projectD/transfer', { userId: users.admin.id })).toBe(200);
      expect(await roleIn('admin')).toBe('OWNER');
      expect(await roleIn('owner')).toBe('ADMIN');
      expect(await prisma.projectMember.count({ where: { projectId: ids.projectD, role: 'OWNER' } })).toBe(1);

      expect(await call('owner', 'POST', '/projects/:projectD/leave')).toBe(200);
      expect(await roleIn('owner')).toBeUndefined();
      expect(await call('admin', 'POST', '/projects/:projectD/leave')).toBe(400);
    });
  });

  describe('inviting an address without an account', () => {
    const NEWCOMER = `${TAG}-nadie@example.test`;
    const invite = async (email: string) => {
      const res = await fetch(`${base}/api/v1/projects/${ids.projectD}/members`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${users.admin.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      return { status: res.status, body: (await res.json()) as { data: Record<string, unknown> } };
    };
    const post = async (route: string, body: unknown) => {
      const res = await fetch(`${base}/api/v1${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as { data: Record<string, unknown> | null } };
    };

    it('answers exactly as for an address with an account', async () => {
      const withAccount = await invite(users.stranger.email);
      const withoutAccount = await invite(NEWCOMER);

      expect([withAccount.status, withoutAccount.status]).toEqual([201, 201]);
      expect(Object.keys(withoutAccount.body.data).sort()).toEqual(Object.keys(withAccount.body.data).sort());
      expect(withoutAccount.body.data).not.toHaveProperty('token');
      const [, , , , options] = (emailService.sendInvitationEmail as jest.Mock).mock.calls.at(-1)!;
      expect(options).toEqual({ hasAccount: false });
    });

    it('shows the invitation behind a link, and nothing for an unknown one', async () => {
      const { token } = (await prisma.projectInvitation.findFirst({ where: { email: NEWCOMER, projectId: ids.projectD } }))!;

      const preview = await post('/invitations/preview', { token });
      expect(preview.status).toBe(200);
      expect(preview.body.data).toEqual({ email: NEWCOMER, projectName: 'd', role: 'MEMBER', expired: false });
      expect((await post('/invitations/preview', { token: 'f'.repeat(64) })).status).toBe(404);
    });

    it('joins the project when the new account verifies its address, with the link and the password', async () => {
      const { token: invitationToken } = (await prisma.projectInvitation.findFirst({ where: { email: NEWCOMER, projectId: ids.projectD } }))!;

      const registered = await post('/auth/register', { name: 'ZZ nadie', email: NEWCOMER, password: 'Propia-1234', invitationToken });
      expect(registered.status).toBe(201);
      const [, , verificationToken, carried] = (emailService.sendVerificationEmail as jest.Mock).mock.calls.at(-1)!;
      expect(carried).toBe(invitationToken);

      expect((await post('/auth/verify-email', { token: verificationToken, password: 'Otra-clave-1', invitationToken })).status).toBe(400);
      const verified = await post('/auth/verify-email', { token: verificationToken, password: 'Propia-1234', invitationToken });

      expect(verified.status).toBe(200);
      expect(verified.body.data).toMatchObject({ projectId: ids.projectD });
      const user = await prisma.user.findUnique({ where: { email: NEWCOMER } });
      expect(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: ids.projectD, userId: user!.id } } }))
        .toMatchObject({ role: 'MEMBER' });
      expect((await prisma.projectInvitation.findFirst({ where: { email: NEWCOMER } }))?.status).toBe('ACCEPTED');
    });
  });

  describe('two invitations to one address at the same moment', () => {
    it('the database keeps one pending invitation per project and address, and a new one once it is answered', async () => {
      const email = `${TAG}-indice@example.test`;
      const data = (token: string) => ({ token, projectId: ids.projectA, email, expiresAt: new Date(Date.now() + 60_000) });
      const first = await prisma.projectInvitation.create({ data: data(`${TAG}-t1`) });

      await expect(prisma.projectInvitation.create({ data: data(`${TAG}-t2`) })).rejects.toMatchObject({ code: 'P2002' });
      await prisma.projectInvitation.update({ where: { id: first.id }, data: { status: 'DECLINED' } });
      await expect(prisma.projectInvitation.create({ data: data(`${TAG}-t3`) })).resolves.toMatchObject({ status: 'PENDING' });
    });

    it('creates only one through the API: the others answer that one is already pending', async () => {
      const email = `${TAG}-doble@example.test`;
      const statuses = await Promise.all([1, 2, 3].map(() => call('owner', 'POST', '/projects/:projectA/members', { email })));

      expect(statuses.sort()).toEqual([201, 409, 409]);
      expect(await prisma.projectInvitation.count({ where: { projectId: ids.projectA, email, status: 'PENDING' } })).toBe(1);
    });
  });

  describe('writes of several steps, in one transaction', () => {
    const joiner  = { id: '', email: `${TAG}-acepta@example.test`, token: '' };
    const invitee = { id: '', email: `${TAG}-cancelada@example.test` };
    const as = (token: string, method: string, route: string, body?: unknown) => fetch(`${base}/api/v1${route}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    beforeAll(async () => {
      const user = await prisma.user.create({ data: { name: 'ZZ acepta', email: joiner.email, emailVerified: true } });
      Object.assign(joiner, { id: user.id, token: signAccessToken({ sub: user.id, email: joiner.email }) });
      invitee.id = (await prisma.user.create({ data: { name: 'ZZ cancelada', email: invitee.email, emailVerified: true } })).id;
    });

    it('creates a project together with its owner', async () => {
      const res = await as(joiner.token, 'POST', '/projects', { name: `${TAG} propio` });
      const { data } = (await res.json()) as { data: { members: Array<{ userId: string; role: string }> } };

      expect(res.status).toBe(201);
      expect(data.members).toEqual([expect.objectContaining({ userId: joiner.id, role: 'OWNER' })]);
    });

    it('joins once when one invitation is accepted twice at the same moment, and tells each manager once', async () => {
      const invitation = await prisma.projectInvitation.create({
        data: { token: `${TAG}-acepta`, projectId: ids.projectC, email: joiner.email, expiresAt: new Date(Date.now() + 60_000) },
      });

      const statuses = await Promise.all([1, 2].map(async () =>
        (await as(joiner.token, 'POST', `/projects/invitations/${invitation.id}/accept`)).status));

      expect(statuses.sort()).toEqual([200, 400]);
      expect(await prisma.projectMember.count({ where: { projectId: ids.projectC, userId: joiner.id } })).toBe(1);
      expect((await prisma.projectInvitation.findUnique({ where: { id: invitation.id } }))?.status).toBe('ACCEPTED');
      const told = await prisma.notification.findMany({ where: { type: 'member.joined', projectId: ids.projectC }, select: { userId: true } });
      expect(told.map((n) => n.userId).sort()).toEqual([users.owner.id, users.admin.id].sort());
    });

    it('cancels an invitation together with the notification that offered it', async () => {
      const invited = await as(users.owner.token, 'POST', `/projects/${ids.projectC}/members`, { email: invitee.email });
      const { data } = (await invited.json()) as { data: { id: string } };
      const offered = { type: 'project.invited', userId: invitee.id };
      expect(invited.status).toBe(201);
      expect(await prisma.notification.count({ where: offered })).toBe(1);

      expect((await as(users.owner.token, 'DELETE', `/projects/${ids.projectC}/invitations/${data.id}`)).status).toBe(200);

      expect(await prisma.projectInvitation.findUnique({ where: { id: data.id } })).toBeNull();
      expect(await prisma.notification.count({ where: offered })).toBe(0);
    });

    it('leaves alone an invitation answered while it was being cancelled', async () => {
      const answered = await prisma.projectInvitation.create({
        data: {
          token: `${TAG}-respondida`, projectId: ids.projectC, email: `${TAG}-respondida@example.test`,
          status: 'ACCEPTED', expiresAt: new Date(Date.now() + 60_000),
        },
      });

      expect(await invitationRepository.cancel(answered.id)).toBe(false);
      expect(await prisma.projectInvitation.findUnique({ where: { id: answered.id } })).not.toBeNull();
    });
  });

  describe('an address that already has an account', () => {
    const post = async (route: string, body: unknown) => {
      const res = await fetch(`${base}/api/v1${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as unknown };
    };

    it('registering answers exactly as for a new address, and its owner is told by email', async () => {
      const fresh = await post('/auth/register', { name: 'ZZ nueva', email: `${TAG}-nueva@example.test`, password: 'Propia-1234' });
      const taken = await post('/auth/register', { name: 'ZZ otra', email: users.outsider.email, password: 'Propia-1234' });

      expect(fresh.status).toBe(201);
      expect(taken).toEqual(fresh);
      expect(emailService.sendAccountExistsEmail).toHaveBeenCalledWith(users.outsider.email, 'ZZ outsider', expect.anything());
      expect(await prisma.user.findUnique({ where: { email: users.outsider.email } })).toMatchObject({ name: 'ZZ outsider', passwordHash: null });
    });

    it('signing in answers the same to a wrong password, an unknown address and an account without a password', async () => {
      const passwordHash = await hashPassword('Propia-1234');
      const verified = `${TAG}-clave@example.test`;
      const pending = `${TAG}-pendiente@example.test`;
      await prisma.user.create({ data: { name: 'ZZ clave', email: verified, passwordHash, emailVerified: true } });
      await prisma.user.create({ data: { name: 'ZZ pendiente', email: pending, passwordHash } });

      const wrong = await post('/auth/login', { email: verified, password: 'Otra-clave-1' });
      expect(wrong.status).toBe(401);
      expect(await post('/auth/login', { email: `${TAG}-nadie-aqui@example.test`, password: 'Otra-clave-1' })).toEqual(wrong);
      expect(await post('/auth/login', { email: users.outsider.email, password: 'Otra-clave-1' })).toEqual(wrong);
      // An account never verified says so only to who knows its password.
      expect(await post('/auth/login', { email: pending, password: 'Otra-clave-1' })).toEqual(wrong);
      expect((await post('/auth/login', { email: pending, password: 'Propia-1234' })).status).toBe(403);
      expect((await post('/auth/login', { email: verified, password: 'Propia-1234' })).status).toBe(200);
    });
  });

  describe('the order of a column, the labels and the comment counts of a task', () => {
    type Card = { id: string; title: string; status: string; position: number; labels: Array<{ label: { id: string } }>; _count: { comments: number } };
    let projectId = '';
    const json = async (method: string, route: string, body?: unknown) => {
      const res = await fetch(`${base}/api/v1/projects/${projectId}${route}`, {
        method,
        headers: { Authorization: `Bearer ${users.owner.token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, data: ((await res.json()) as { data: unknown }).data };
    };
    const board = async () => (await json('GET', '/tasks')).data as Card[];
    const card = async (title: string) => (await board()).find((task) => task.title === title)!;
    /** A column as the board reads it: "title:position", in the order the API gives. */
    const column = async (status: string) =>
      (await board()).filter((task) => task.status === status).map((task) => `${task.title}:${task.position}`);

    beforeAll(async () => {
      projectId = (await prisma.project.create({
        data: { name: 'orden', slug: `${TAG}-orden`, members: { create: [{ userId: users.owner.id, role: Role.OWNER }] } },
      })).id;
    });

    it('puts each new task at the end of its column, also when several arrive at the same moment', async () => {
      for (const title of ['uno', 'dos', 'tres']) expect((await json('POST', '/tasks', { title, status: 'TODO' })).status).toBe(201);
      expect(await column('TODO')).toEqual(['uno:0', 'dos:1', 'tres:2']);

      await Promise.all(['a', 'b', 'c', 'd'].map((title) => json('POST', '/tasks', { title, status: 'BACKLOG' })));
      expect((await board()).filter((task) => task.status === 'BACKLOG').map((task) => task.position)).toEqual([0, 1, 2, 3]);
    });

    it('puts a moved task where it was dropped and numbers its column again', async () => {
      const moved = await json('PUT', `/tasks/${(await card('tres')).id}`, { position: 0 });
      expect(moved.data).toMatchObject({ title: 'tres', position: 0 });
      expect(await column('TODO')).toEqual(['tres:0', 'uno:1', 'dos:2']);

      await json('PUT', `/tasks/${(await card('uno')).id}`, { status: 'DONE', position: 0 });
      expect(await column('DONE')).toEqual(['uno:0']);
      expect(await column('TODO')).toEqual(['tres:0', 'dos:2']);
    });

    it('sends a task whose status changes to the end of its new column', async () => {
      await json('PUT', `/tasks/${(await card('tres')).id}`, { status: 'DONE' });
      expect(await column('DONE')).toEqual(['uno:0', 'tres:1']);
    });

    it('keeps one order for tasks that share a position: the oldest first', async () => {
      await prisma.$executeRaw`UPDATE tasks SET position = 0 WHERE project_id = ${projectId} AND status = 'DONE'`;
      expect(await column('DONE')).toEqual(['uno:0', 'tres:0']);
    });

    it('saves the labels with the rest of the task and answers it with them, only labels of the project', async () => {
      const label = await prisma.label.create({ data: { projectId, name: 'Etiqueta', color: '#123456' } });
      const dos = await card('dos');

      const saved = await json('PUT', `/tasks/${dos.id}`, { labelIds: [label.id], title: 'dos' });
      expect(saved.status).toBe(200);
      expect((saved.data as Card).labels.map((l) => l.label.id)).toEqual([label.id]);
      expect((await json('PUT', `/tasks/${dos.id}`, { labelIds: [ids.labelB] })).status).toBe(400);
      expect((await card('dos')).labels.map((l) => l.label.id)).toEqual([label.id]);
      expect(((await json('PUT', `/tasks/${dos.id}`, { labelIds: [] })).data as Card).labels).toEqual([]);
    });

    it('counts the comments of each task on the board and of a task alone', async () => {
      const dos = await card('dos');
      await prisma.comment.createMany({ data: ['uno', 'dos'].map((content) => ({ taskId: dos.id, authorId: users.owner.id, content })) });

      const counts = Object.fromEntries((await board()).map((task) => [task.title, task._count.comments]));
      expect(counts).toMatchObject({ uno: 0, dos: 2, tres: 0 });
      expect(((await json('GET', `/tasks/${dos.id}`)).data as Card)._count).toEqual({ comments: 2 });
    });
  });

  describe('deleting a task', () => {
    it('archives it: it disappears, and whoever could delete it can restore it', async () => {
      const task = await prisma.task.create({ data: { title: `${TAG} borrable`, projectId: ids.projectA, creatorId: users.member.id } });
      const route = `/projects/:projectA/tasks/${task.id}`;

      expect(await call('member', 'DELETE', route)).toBe(200);
      expect(await call('member', 'GET', route)).toBe(404);
      expect((await prisma.task.findUnique({ where: { id: task.id } }))?.archivedAt).not.toBeNull();

      expect(await call('extra', 'POST', `${route}/restore`)).toBe(403);
      expect(await call('member', 'POST', `${route}/restore`)).toBe(200);
      expect(await call('member', 'GET', route)).toBe(200);
      expect(await call('member', 'POST', `${route}/restore`)).toBe(404);
    });
  });

  describe('due-date reminders', () => {
    const route = '/users/me/notification-preferences';
    const request = async (who: Who, method: string, body?: unknown) => {
      const res = await fetch(`${base}/api/v1${route}`, {
        method,
        headers: { Authorization: `Bearer ${users[who].token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as { data: { types: Array<{ type: string; inApp: boolean; email: boolean | null }>; mutedProjectIds: string[] } } };
    };

    it('saves each person\'s settings, and mutes only their own projects', async () => {
      const saved = await request('member', 'PUT', {
        types: [{ type: 'comment.created', inApp: false }], mutedProjectIds: [ids.projectB, ids.projectA],
      });

      expect(saved.status).toBe(200);
      expect(saved.body.data.types.find((t) => t.type === 'comment.created')).toEqual({ type: 'comment.created', inApp: false, email: null });
      expect(saved.body.data.mutedProjectIds).toEqual([ids.projectA]);

      const unmuted = await request('member', 'PUT', { mutedProjectIds: [] });
      expect(unmuted.body.data.mutedProjectIds).toEqual([]);
    });

    it('reminds each assignee once, also when the job runs twice, and nothing from a muted project', async () => {
      const today = new Date().toISOString().slice(0, 10);
      const due = await prisma.task.create({ data: {
        title: `${TAG} vence hoy`, projectId: ids.projectA, creatorId: users.owner.id, dueDate: new Date(`${today}T00:00:00Z`),
        assignees: { create: [{ userId: users.member.id }, { userId: users.admin.id }] },
      } });
      await request('admin', 'PUT', { mutedProjectIds: [ids.projectA] });

      await sendDueReminders(new Date(`${today}T12:00:00Z`));
      await sendDueReminders(new Date(`${today}T12:00:00Z`));

      const reminded = await prisma.notification.findMany({ where: { taskId: due.id, type: 'task.due' } });
      expect(reminded.map((n) => n.userId)).toEqual([users.member.id]);
      expect(await prisma.taskReminder.count({ where: { taskId: due.id } })).toBe(1);
      const digests = (emailService.sendDueDigest as jest.Mock).mock.calls.filter(([to]) => to === users.member.email);
      expect(digests).toHaveLength(1);
      expect(digests[0][2]).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: due.id, kind: 'due_today' })]));

      // Out of the way of the other tests ("my tasks" lists the member's open tasks).
      await prisma.task.delete({ where: { id: due.id } });
      await request('admin', 'PUT', { mutedProjectIds: [] });
    });
  });

  describe('searching the tasks of a project', () => {
    const titles = async (search: string) => {
      const res = await fetch(`${base}/api/v1/projects/${ids.projectB}/tasks?search=${encodeURIComponent(search)}`, {
        headers: { Authorization: `Bearer ${users.stranger.token}` },
      });
      return ((await res.json()) as { data: Array<{ title: string }> }).data.map((t) => t.title).sort();
    };

    beforeAll(async () => {
      const task = (title: string, description: string | null = null) =>
        prisma.task.create({ data: { title, description, projectId: ids.projectB, creatorId: users.stranger.id } });
      await task('Diseño del login');
      await task('Pagos con tarjeta', 'Revisar el DISEÑO del formulario');
      await task('50% hecho');
      await task('Avance 50');
    });

    it('ignores case and accents, in the title and in the description', async () => {
      expect(await titles('diseno')).toEqual(['Diseño del login', 'Pagos con tarjeta']);
      expect(await titles('DISEÑO')).toEqual(['Diseño del login', 'Pagos con tarjeta']);
    });

    it('needs every word, anywhere', async () => {
      expect(await titles('login diseno')).toEqual(['Diseño del login']);
      expect(await titles('diseno inexistente')).toEqual([]);
    });

    it('takes % and _ literally', async () => {
      expect(await titles('50%')).toEqual(['50% hecho']);
      expect(await titles('_')).toEqual([]);
    });
  });

  describe('"my tasks"', () => {
    it('lists the open tasks assigned to the user, soonest due first, only in projects they are a member of', async () => {
      const assigned = (title: string, fields: Record<string, unknown> = {}) => prisma.task.create({
        data: { title: `${TAG} ${title}`, projectId: ids.projectA, creatorId: users.owner.id, assignees: { create: { userId: users.member.id } }, ...fields },
      });
      const withDate = await assigned('con fecha', { dueDate: new Date('2026-12-10T00:00:00Z') });
      await assigned('terminada', { status: 'DONE' });
      await prisma.taskAssignee.createMany({ data: [
        { taskId: ids.memberTask, userId: users.member.id },
        // A project the member is not in (data from before assignments were checked).
        { taskId: ids.taskB, userId: users.member.id },
      ] });

      const res = await fetch(`${base}/api/v1/tasks?assignee=me`, { headers: { Authorization: `Bearer ${users.member.token}` } });
      const body = (await res.json()) as { data: Array<{ id: string; project: { id: string } }> };

      expect(res.status).toBe(200);
      expect(body.data.map((t) => t.id)).toEqual([withDate.id, ids.memberTask]);
      expect(body.data[0].project.id).toBe(ids.projectA);
    });

    it('answers 422 to anything but assignee=me', async () => {
      expect(await call('member', 'GET', '/tasks')).toBe(422);
      expect(await call('member', 'GET', `/tasks?assignee=${users.owner.id}`)).toBe(422);
    });
  });

  describe('the OWNER', () => {
    it('can invite an ADMIN', async () => {
      expect(await call('owner', 'POST', '/projects/:projectA/members', { email: `${TAG}-stranger@example.test`, role: 'ADMIN' })).toBe(201);
    });

    it('deletes the project, only typing its name, and only the owner can: it is archived', async () => {
      expect(await call('admin', 'DELETE', '/projects/:projectC', { confirmName: 'c' })).toBe(403);
      expect(await call('owner', 'DELETE', '/projects/:projectC', { confirmName: 'otro' })).toBe(400);
      expect(await call('owner', 'DELETE', '/projects/:projectC', {})).toBe(422);
      expect(OK).toContain(await call('owner', 'DELETE', '/projects/:projectC', { confirmName: 'c' }));

      expect((await prisma.project.findUnique({ where: { id: ids.projectC } }))?.archivedAt).not.toBeNull();
      expect(await call('owner', 'GET', '/projects/:projectC')).toBe(404);
      expect(await call('admin', 'GET', '/projects/:projectC/tasks')).toBe(404);
    });

    it('restores the deleted project, and only the owner can', async () => {
      const list = async (who: Who, route: string) => {
        const res = await fetch(`${base}/api/v1${route}`, { headers: { Authorization: `Bearer ${users[who].token}` } });
        return ((await res.json()) as { data: Array<{ id: string }> }).data.map((p) => p.id);
      };
      expect(await list('owner', '/projects/archived')).toContain(ids.projectC);
      expect(await list('owner', '/projects')).not.toContain(ids.projectC);

      expect(await call('admin', 'POST', '/projects/:projectC/restore')).toBe(403);
      expect(OK).toContain(await call('owner', 'POST', '/projects/:projectC/restore'));
      expect(await call('admin', 'GET', '/projects/:projectC')).toBe(200);
      expect(await list('owner', '/projects')).toContain(ids.projectC);
    });

    it('the daily purge removes for good what was deleted more than 30 days ago, and nothing newer', async () => {
      expect(OK).toContain(await call('owner', 'DELETE', '/projects/:projectC', { confirmName: 'c' }));
      const taskInB = await prisma.task.create({ data: { title: `${TAG} vieja`, projectId: ids.projectB, creatorId: users.stranger.id, archivedAt: new Date() } });

      await purgeArchived(new Date(Date.now() + 29 * 24 * 60 * 60 * 1000));
      expect(await prisma.project.findUnique({ where: { id: ids.projectC } })).not.toBeNull();

      await purgeArchived(new Date(Date.now() + 31 * 24 * 60 * 60 * 1000));
      expect(await prisma.project.findUnique({ where: { id: ids.projectC } })).toBeNull();
      expect(await prisma.task.findUnique({ where: { id: taskInB.id } })).toBeNull();
      expect(await prisma.project.findUnique({ where: { id: ids.projectB } })).not.toBeNull();
    });
  });
});
