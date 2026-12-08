/**
 * Changing several tasks at once (the list's selection), end to end: the real API against a real PostgreSQL
 * database. Only the activity log (MongoDB) and email are replaced. Needs TEST_DATABASE_URL.
 */
import http from 'http';
import { AddressInfo } from 'net';
import { Role, TaskStatus } from '@prisma/client';
import app from '../app';
import { prisma } from '../config/database.config';
import { signAccessToken } from '../utils/jwt.utils';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/activity.repository', () => ({
  activityRepository: {
    create:                jest.fn().mockResolvedValue(undefined),
    createMany:            jest.fn().mockResolvedValue([]),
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

// ── Data ───────────────────────────────────────────────────────────────
const runs = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const TAG = `zz-bulk-${Date.now()}`;

type Who = 'owner' | 'member' | 'outsider';
const users = {} as Record<Who, { id: string; email: string; token: string }>;
const ids: Record<string, string> = {};

let server: http.Server;
let base = '';

type Body = { message?: string; data?: Array<{ id: string; status: string; priority: string }> | null } | null;

const call = async (who: Who, method: string, route: string, body?: unknown) => {
  const res = await fetch(`${base}/api/v1${route}`, {
    method,
    headers: { Authorization: `Bearer ${users[who].token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as Body };
};

const bulk = () => `/projects/${ids.project}/tasks/bulk`;
const task = (id: string) => prisma.task.findUniqueOrThrow({ where: { id }, include: { assignees: true } });
/** A column of the project as the board shows it: by position. */
const column = async (status: TaskStatus) =>
  (await prisma.task.findMany({
    where: { projectId: ids.project, status, archivedAt: null },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { title: true, position: true },
  }));

runs('several tasks at once, end to end', () => {
  beforeAll(async () => {
    for (const who of ['owner', 'member', 'outsider'] as Who[]) {
      const email = `${TAG}-${who}@example.test`;
      const user = await prisma.user.create({ data: { name: `ZZ ${who}`, email, emailVerified: true } });
      users[who] = { id: user.id, email, token: signAccessToken({ sub: user.id, email }) };
    }
    const project = async (name: string, members: Array<[Who, Role]>) => (await prisma.project.create({
      data: { name, slug: `${TAG}-${name}`, members: { create: members.map(([who, role]) => ({ userId: users[who].id, role })) } },
    })).id;
    ids.project = await project('a', [['owner', Role.OWNER], ['member', Role.MEMBER]]);
    ids.other   = await project('b', [['outsider', Role.OWNER]]);

    const create = async (key: string, title: string, status: TaskStatus, position: number, creator: Who, projectId = ids.project) => {
      ids[key] = (await prisma.task.create({ data: { title, status, position, projectId, creatorId: users[creator].id } })).id;
    };
    await create('uno', 'Uno', TaskStatus.TODO, 0, 'owner');
    await create('dos', 'Dos', TaskStatus.TODO, 1, 'owner');
    await create('tres', 'Tres', TaskStatus.TODO, 2, 'member');
    await create('hecha1', 'Hecha 1', TaskStatus.DONE, 0, 'owner');
    await create('hecha2', 'Hecha 2', TaskStatus.DONE, 1, 'owner');
    await create('ajena', 'De otro proyecto', TaskStatus.TODO, 0, 'outsider', ids.other);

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

  it('a MEMBER gets 403 when one of the tasks is not theirs, and none of them changes', async () => {
    const res = await call('member', 'PATCH', bulk(), { taskIds: [ids.tres, ids.uno], status: 'DONE' });

    expect(res.status).toBe(403);
    expect((await task(ids.tres)).status).toBe(TaskStatus.TODO);
    expect((await task(ids.uno)).status).toBe(TaskStatus.TODO);
  });

  it('a task of another project makes the whole change 404', async () => {
    const res = await call('owner', 'PATCH', bulk(), { taskIds: [ids.uno, ids.ajena], priority: 'HIGH' });

    expect(res.status).toBe(404);
    expect((await task(ids.uno)).priority).toBe('MEDIUM');
    expect((await task(ids.ajena)).priority).toBe('MEDIUM');
  });

  it('moves the tasks whose status differs to the end of the column, in the order given, and answers only those', async () => {
    const untouched = (await task(ids.hecha1)).updatedAt;

    const res = await call('owner', 'PATCH', bulk(), { taskIds: [ids.dos, ids.hecha1, ids.uno], status: 'DONE' });

    expect(res.status).toBe(200);
    expect(res.body?.data?.map((t) => t.id)).toEqual([ids.dos, ids.uno]);
    expect(await column(TaskStatus.DONE)).toEqual([
      { title: 'Hecha 1', position: 0 }, { title: 'Hecha 2', position: 1 }, { title: 'Dos', position: 2 }, { title: 'Uno', position: 3 },
    ]);
    expect((await task(ids.hecha1)).updatedAt).toEqual(untouched);
  });

  it('assigns a member to the tasks that lack them, and tells them once for all of them', async () => {
    const res = await call('owner', 'PATCH', bulk(), {
      taskIds: [ids.uno, ids.dos, ids.tres], assign: users.member.id, priority: 'HIGH',
    });

    expect(res.status).toBe(200);
    expect(res.body?.data?.map((t) => [t.id, t.priority])).toEqual([[ids.uno, 'HIGH'], [ids.dos, 'HIGH'], [ids.tres, 'HIGH']]);
    for (const key of ['uno', 'dos', 'tres']) {
      expect((await task(ids[key])).assignees.map((a) => a.userId)).toEqual([users.member.id]);
    }
    const notices = await prisma.notification.findMany({ where: { userId: users.member.id } });
    expect(notices.map((n) => [n.title, n.body, n.projectId, n.taskId])).toEqual([
      ['Te asignaron 3 tareas', 'ZZ owner te asignó "Uno", "Dos" y "Tres"', ids.project, null],
    ]);

    // The same again changes nothing: no task, no second notice.
    const again = await call('owner', 'PATCH', bulk(), { taskIds: [ids.uno, ids.dos, ids.tres], assign: users.member.id, priority: 'HIGH' });
    expect(again.status).toBe(200);
    expect(again.body?.data).toEqual([]);
    expect(await prisma.notification.count({ where: { userId: users.member.id } })).toBe(1);
  });

  it('a MEMBER changes tasks they created or are assigned to, and can take themselves off', async () => {
    const res = await call('member', 'PATCH', bulk(), { taskIds: [ids.uno, ids.tres], unassign: users.member.id });

    expect(res.status).toBe(200);
    expect((await task(ids.uno)).assignees).toEqual([]);
    expect((await task(ids.tres)).assignees).toEqual([]);
    expect((await task(ids.dos)).assignees.map((a) => a.userId)).toEqual([users.member.id]);
  });

  it('refuses to assign someone outside the project', async () => {
    const res = await call('owner', 'PATCH', bulk(), { taskIds: [ids.uno], assign: users.outsider.id });

    expect(res.status).toBe(400);
    expect((await task(ids.uno)).assignees).toEqual([]);
  });

  it('deletes several tasks, and one request restores them all', async () => {
    expect((await call('owner', 'DELETE', bulk(), { taskIds: [ids.uno, ids.dos] })).status).toBe(200);
    const listed = async () => (await call('owner', 'GET', `/projects/${ids.project}/tasks`)).body?.data?.map((t) => t.id) ?? [];
    expect(await listed()).not.toEqual(expect.arrayContaining([ids.uno]));
    expect(await listed()).not.toEqual(expect.arrayContaining([ids.dos]));
    // A deleted task is no longer there to change.
    expect((await call('owner', 'PATCH', bulk(), { taskIds: [ids.uno], priority: 'LOW' })).status).toBe(404);

    const restored = await call('owner', 'POST', `${bulk()}/restore`, { taskIds: [ids.uno, ids.dos] });

    expect(restored.status).toBe(200);
    expect(restored.body?.data?.map((t) => t.id).sort()).toEqual([ids.uno, ids.dos].sort());
    expect(await listed()).toEqual(expect.arrayContaining([ids.uno, ids.dos]));
    expect((await call('owner', 'POST', `${bulk()}/restore`, { taskIds: [ids.uno] })).status).toBe(404);
  });

  it('changes into one column at the same time, several and single, leave its positions in order, none repeated', async () => {
    const results = await Promise.all([
      call('owner', 'PATCH', bulk(), { taskIds: [ids.uno, ids.hecha2], status: 'IN_REVIEW' }),
      call('owner', 'PATCH', bulk(), { taskIds: [ids.dos], status: 'IN_REVIEW' }),
      call('owner', 'PUT', `/projects/${ids.project}/tasks/${ids.tres}`, { status: 'IN_REVIEW' }),
    ]);

    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await column(TaskStatus.IN_REVIEW)).map((t) => t.position)).toEqual([0, 1, 2, 3]);
  });
});
