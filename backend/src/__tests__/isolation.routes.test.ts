/**
 * Route wiring for project isolation: mounts the real API router (routes/index.ts) with its access
 * middlewares, with the database and the controllers mocked, to check that a task, comment or label can
 * only be reached through the project it belongs to, that the MEMBER rule applies to label changes, and
 * that project bodies only accept name and description.
 */
import http from 'http';
import { AddressInfo } from 'net';
import express, { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/database.config';
import { taskController } from '../controllers/task.controller';
import { commentController } from '../controllers/comment.controller';
import { labelController } from '../controllers/label.controller';
import { projectController } from '../controllers/project.controller';
import apiRouter from '../routes/index';

// ── Mocks ──────────────────────────────────────────────────────────────
type MockReq = { body: unknown };
type MockRes = { status: (code: number) => { json: (body: unknown) => void } };

jest.mock('../config/database.config', () => ({
  prisma: {
    projectMember: { findUnique: jest.fn() },
    task:          { findFirst: jest.fn(), findMany: jest.fn() },
  },
}));

jest.mock('../middlewares/auth.middleware', () => ({
  authenticate: (req: { auth?: unknown }, _res: unknown, next: () => void) => {
    req.auth = { sub: '66666666-6666-4666-8666-666666666666', email: 'user@test.dev' };
    next();
  },
}));

// Routers this test does not exercise (they pull in passport, uploads, Mongo…).
jest.mock('../routes/auth.routes',         () => ({ __esModule: true, default: jest.requireActual('express').Router() }));
jest.mock('../routes/user.routes',         () => ({ __esModule: true, default: jest.requireActual('express').Router() }));
jest.mock('../routes/notification.routes', () => ({ __esModule: true, default: jest.requireActual('express').Router() }));
jest.mock('../routes/activity.routes',     () => ({ __esModule: true, default: jest.requireActual('express').Router() }));
jest.mock('../routes/stats.routes',        () => ({ __esModule: true, default: jest.requireActual('express').Router() }));

// Each controller handler answers 200 with the body it received.
jest.mock('../controllers/task.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return {
    taskController: {
      getAll: ok(), getMine: ok(), getById: ok(), create: ok(), update: ok(), delete: ok(), restore: ok(),
      bulkUpdate: ok(), bulkDelete: ok(), bulkRestore: ok(),
    },
  };
});
jest.mock('../controllers/comment.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return { commentController: { getByTask: ok(), create: ok(), update: ok(), delete: ok() } };
});
jest.mock('../controllers/label.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return {
    labelController: { getAll: ok(), create: ok(), update: ok(), delete: ok(), addToTask: ok(), removeFromTask: ok() },
  };
});
jest.mock('../controllers/project.controller', () => {
  const ok = () => jest.fn((req: MockReq, res: MockRes) => res.status(200).json({ body: req.body }));
  return {
    projectController: {
      changeMemberRole: ok(), transferOwnership: ok(), leave: ok(), previewInvitation: ok(), restore: ok(), getArchived: ok(),
      getAll: ok(), getById: ok(), create: ok(), update: ok(), delete: ok(), inviteMember: ok(), cancelInvitation: ok(), resendInvitation: ok(), removeMember: ok(),
      acceptInvitation: ok(), declineInvitation: ok(), acceptInvitationById: ok(), declineInvitationById: ok(),
    },
  };
});

const findMember = prisma.projectMember.findUnique as jest.Mock;
const findTask   = prisma.task.findFirst as jest.Mock;
const findTasks  = prisma.task.findMany as jest.Mock;

const PROJECT = '11111111-1111-4111-8111-111111111111';
const TASK    = '33333333-3333-4333-8333-333333333333';
const LABEL   = '44444444-4444-4444-8444-444444444444';
const COMMENT = '55555555-5555-4555-8555-555555555555';
const USER    = '66666666-6666-4666-8666-666666666666';
const OTHER   = '77777777-7777-4777-8777-777777777777';

const API = '/api/v1';

// ── Test server (same parsers and prefix as app.ts) ────────────────────
let server: http.Server;
let base = '';

beforeAll((done) => {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(API, apiRouter);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ message: err.message });
  });
  server = app.listen(0, '127.0.0.1', () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});

afterAll((done) => { server.close(done); });

type Reply = { status: number; body: { body?: unknown } | null };
type Payload = { json?: unknown; raw?: string; form?: string };

const send = (method: string, path: string, payload: Payload = {}) =>
  new Promise<Reply>((resolve, reject) => {
    const data = payload.form ?? payload.raw ?? (payload.json === undefined ? undefined : JSON.stringify(payload.json));
    const headers = data === undefined ? {} : {
      'Content-Type':   payload.form ? 'application/x-www-form-urlencoded' : 'application/json',
      'Content-Length': Buffer.byteLength(data),
    };
    const req = http.request(base + API + path, { method, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });

const handlers = () =>
  [taskController, commentController, labelController, projectController].flatMap((c) => Object.values(c)) as jest.Mock[];

// ── Tests ──────────────────────────────────────────────────────────────
describe('routes that take a :taskId', () => {
  beforeEach(() => {
    findMember.mockResolvedValue({ role: 'OWNER' });
    findTask.mockResolvedValue(null); // the task is not part of :projectId
  });

  it.each([
    ['GET',    `/projects/${PROJECT}/tasks/${TASK}`],
    ['PUT',    `/projects/${PROJECT}/tasks/${TASK}`],
    ['DELETE', `/projects/${PROJECT}/tasks/${TASK}`],
    ['GET',    `/projects/${PROJECT}/tasks/${TASK}/comments`],
    ['POST',   `/projects/${PROJECT}/tasks/${TASK}/comments`],
    ['PUT',    `/projects/${PROJECT}/tasks/${TASK}/comments/${COMMENT}`],
    ['DELETE', `/projects/${PROJECT}/tasks/${TASK}/comments/${COMMENT}`],
    ['POST',   `/projects/${PROJECT}/labels/${LABEL}/tasks/${TASK}`],
    ['DELETE', `/projects/${PROJECT}/labels/${LABEL}/tasks/${TASK}`],
  ])('%s %s answers 404 without reaching the controller when the task is in another project', async (method, path) => {
    const res = await send(method, path, { json: { title: 'x', content: 'x' } });

    expect(res.status).toBe(404);
    expect(findTask).toHaveBeenCalledWith(expect.objectContaining({ where: { id: TASK, projectId: PROJECT, archivedAt: null } }));
    handlers().forEach((handler) => expect(handler).not.toHaveBeenCalled());
  });

  it('reaches the controller when the task is part of the project', async () => {
    findTask.mockResolvedValue({ creatorId: USER, assignees: [] });

    const res = await send('GET', `/projects/${PROJECT}/tasks/${TASK}/comments`);

    expect(res.status).toBe(200);
    expect(commentController.getByTask).toHaveBeenCalled();
  });

  it('answers 404 to a malformed ID without querying the database', async () => {
    const res = await send('GET', `/projects/${PROJECT}/tasks/%00`);

    expect(res.status).toBe(404);
    expect(findTask).not.toHaveBeenCalled();
  });
});

describe('label-task routes follow the rule for editing the task', () => {
  it.each(['POST', 'DELETE'])('%s answers 403 to a MEMBER who neither created the task nor is assigned to it', async (method) => {
    findMember.mockResolvedValue({ role: 'MEMBER' });
    findTask.mockResolvedValue({ creatorId: OTHER, assignees: [{ userId: OTHER }] });

    const res = await send(method, `/projects/${PROJECT}/labels/${LABEL}/tasks/${TASK}`);

    expect(res.status).toBe(403);
    expect(labelController.addToTask).not.toHaveBeenCalled();
    expect(labelController.removeFromTask).not.toHaveBeenCalled();
  });

  it('lets the MEMBER who created the task change its labels', async () => {
    findMember.mockResolvedValue({ role: 'MEMBER' });
    findTask.mockResolvedValue({ creatorId: USER, assignees: [] });

    const res = await send('POST', `/projects/${PROJECT}/labels/${LABEL}/tasks/${TASK}`);

    expect(res.status).toBe(200);
    expect(labelController.addToTask).toHaveBeenCalled();
  });
});

describe('input validation of tasks, comments, labels and invitations', () => {
  beforeEach(() => {
    findMember.mockResolvedValue({ role: 'OWNER' });
    findTask.mockResolvedValue({ creatorId: USER, assignees: [] });
  });

  const tasks    = `/projects/${PROJECT}/tasks`;
  const comments = `/projects/${PROJECT}/tasks/${TASK}/comments`;

  it.each([
    ['POST', tasks,                       { title: 'x'.repeat(201) }],
    ['POST', tasks,                       { title: ['Tarea'] }],
    ['POST', tasks,                       { title: 'Tarea', description: 'x'.repeat(10001) }],
    ['POST', tasks,                       { title: 'Tarea', assigneeIds: 'todos' }],
    ['POST', tasks,                       { title: 'Tarea', assigneeIds: ['no-es-un-id'] }],
    ['POST', tasks,                       { title: 'Tarea', labelIds: Array(51).fill(LABEL) }],
    ['PUT',  `${tasks}/${TASK}`,          { position: -1 }],
    ['PUT',  `${tasks}/${TASK}`,          { position: 'arriba' }],
    ['POST', comments,                    { content: 'x'.repeat(5001) }],
    ['POST', comments,                    { content: { $ne: '' } }],
    ['POST', comments,                    { content: 'Hola', mentionIds: ['@ana'] }],
    ['PUT',  `${comments}/${COMMENT}`,    { content: '   ' }],
    ['POST', `/projects/${PROJECT}/labels`, { name: 'x'.repeat(51), color: '#123456' }],
    ['POST', `/projects/${PROJECT}/labels`, { name: 'Bug', color: 'rojo' }],
    ['POST', '/projects/invitations/accept', { token: { $gt: '' } }],
  ])('%s %s refuses %j with 422', async (method, path, json) => {
    const res = await send(method, path, { json });

    expect(res.status).toBe(422);
    expect(handlers().filter((handler) => handler.mock.calls.length)).toHaveLength(0);
  });

  it.each([
    ['?status=ARCHIVADA'],
    ['?priority=URGENTE'],
    ['?assigneeId=ana'],
    ['?status=TODO&status=DONE'],
    [`?search=${'x'.repeat(201)}`],
  ])('GET tasks%s refuses the filter with 422 instead of reaching the database', async (filters) => {
    const res = await send('GET', tasks + filters);

    expect(res.status).toBe(422);
    expect(taskController.getAll).not.toHaveBeenCalled();
  });

  it('lets valid bodies and filters through', async () => {
    expect((await send('POST', tasks, { json: { title: 'Tarea', assigneeIds: [USER], labelIds: [LABEL] } })).status).toBe(200);
    expect((await send('PUT', `${tasks}/${TASK}`, { json: { status: 'DONE', position: 3 } })).status).toBe(200);
    expect((await send('GET', `${tasks}?status=TODO&priority=HIGH&assigneeId=${USER}&search=login`)).status).toBe(200);
    expect((await send('POST', comments, { json: { content: 'Hola', mentionIds: [OTHER] } })).status).toBe(200);
    expect((await send('POST', `/projects/${PROJECT}/labels`, { json: { name: 'Bug', color: '#ff0000' } })).status).toBe(200);
  });
});

describe('project create and update', () => {
  beforeEach(() => findMember.mockResolvedValue({ role: 'OWNER' }));

  it.each([
    ['POST', '/projects',            { name: 'Web', members: { create: [{ role: 'MEMBER', user: { connect: { email: 'v@test.dev' } } }] } }],
    ['POST', '/projects',            { name: 'Web', id: '00000000-0000-4000-8000-000000000000' }],
    ['POST', '/projects',            { name: { set: 'Web' } }],
    ['POST', '/projects',            { description: 'sin nombre' }],
    ['PUT',  `/projects/${PROJECT}`, { slug: 'robado' }],
    ['PUT',  `/projects/${PROJECT}`, { tasks: { connect: [{ id: TASK }] } }],
    ['PUT',  `/projects/${PROJECT}`, { members: { update: { where: {}, data: { user: { update: { passwordHash: 'x' } } } } } }],
    ['PUT',  `/projects/${PROJECT}`, { description: { set: null } }],
  ])('%s %s rejects %j with 422', async (method, path, json) => {
    const res = await send(method, path, { json });

    expect(res.status).toBe(422);
    expect(projectController.create).not.toHaveBeenCalled();
    expect(projectController.update).not.toHaveBeenCalled();
  });

  it.each([
    '{"name":"Web","__proto__":null}',
    '{"name":"Web","__proto__":{"slug":"robado"}}',
    '{"name":"Web","constructor":"x"}',
    '{"name":"Web","toString":null}',
    '[{"name":"Web"}]',
  ])('rejects the raw body %s with 422', async (raw) => {
    const res = await send('POST', '/projects', { raw });

    expect(res.status).toBe(422);
    expect(projectController.create).not.toHaveBeenCalled();
  });

  it.each([
    'name=Web&members[create][0][role]=MEMBER',
    'name=Web&constructor=x',
  ])('also rejects extra fields sent as a form: %s', async (form) => {
    const res = await send('POST', '/projects', { form });

    expect(res.status).toBe(422);
    expect(projectController.create).not.toHaveBeenCalled();
  });

  it('passes the trimmed name and a null description to the controller', async () => {
    const res = await send('POST', '/projects', { json: { name: '  Web  ', description: null } });

    expect(res.status).toBe(200);
    expect(res.body?.body).toEqual({ name: 'Web', description: null });
  });

  it('accepts a partial update', async () => {
    const res = await send('PUT', `/projects/${PROJECT}`, { json: { description: '  Nueva descripción  ' } });

    expect(res.status).toBe(200);
    expect(res.body?.body).toEqual({ description: 'Nueva descripción' });
  });

  it('rejects a name longer than 200 characters', async () => {
    const res = await send('POST', '/projects', { json: { name: 'x'.repeat(201) } });

    expect(res.status).toBe(422);
  });
});

describe('several tasks at once (the list selection)', () => {
  const bulk   = `/projects/${PROJECT}/tasks/bulk`;
  const TASK_2 = '88888888-8888-4888-8888-888888888888';
  const mine   = { creatorId: USER, assignees: [] };
  const theirs = { creatorId: OTHER, assignees: [{ userId: OTHER }] };

  beforeEach(() => {
    findMember.mockResolvedValue({ role: 'OWNER' });
    findTasks.mockResolvedValue([mine, mine]);
  });

  it.each([
    ['PATCH',  bulk,                 {}],
    ['PATCH',  bulk,                 { taskIds: [], status: 'DONE' }],
    ['PATCH',  bulk,                 { taskIds: TASK, status: 'DONE' }],
    ['PATCH',  bulk,                 { taskIds: ['tarea-1'], status: 'DONE' }],
    ['PATCH',  bulk,                 { taskIds: Array(501).fill(TASK), status: 'DONE' }],
    ['PATCH',  bulk,                 { taskIds: [TASK] }],
    ['PATCH',  bulk,                 { taskIds: [TASK], status: 'ARCHIVADA' }],
    ['PATCH',  bulk,                 { taskIds: [TASK], priority: null }],
    ['PATCH',  bulk,                 { taskIds: [TASK], assign: 'ana' }],
    ['PATCH',  bulk,                 { taskIds: [TASK], assign: USER, unassign: USER }],
    ['PATCH',  bulk,                 { taskIds: [TASK], status: 'DONE', title: 'Otra' }],
    ['DELETE', bulk,                 {}],
    ['DELETE', bulk,                 { taskIds: [TASK], status: 'DONE' }],
    ['POST',   `${bulk}/restore`,    { taskIds: ['%00'] }],
  ])('%s %s refuses %j with 422, before reading any task', async (method, path, json) => {
    const res = await send(method, path, { json });

    expect(res.status).toBe(422);
    expect(findTasks).not.toHaveBeenCalled();
    expect(handlers().filter((handler) => handler.mock.calls.length)).toHaveLength(0);
  });

  it.each([
    ['PATCH',  bulk,              () => taskController.bulkUpdate,  { taskIds: [TASK, TASK_2], status: 'DONE', priority: 'HIGH', assign: OTHER }],
    ['DELETE', bulk,              () => taskController.bulkDelete,  { taskIds: [TASK, TASK_2] }],
    ['POST',   `${bulk}/restore`, () => taskController.bulkRestore, { taskIds: [TASK, TASK_2] }],
  ])('%s %s reaches its own handler, not the one for a single task', async (method, path, handler, json) => {
    const res = await send(method, path, { json });

    expect(res.status).toBe(200);
    expect(handler()).toHaveBeenCalledTimes(1);
    expect(taskController.update).not.toHaveBeenCalled();
    expect(taskController.delete).not.toHaveBeenCalled();
    expect(taskController.restore).not.toHaveBeenCalled();
  });

  it('answers 404, and changes nothing, when one of the tasks is not in the project (or is deleted)', async () => {
    findTasks.mockResolvedValue([mine]);

    const res = await send('PATCH', bulk, { json: { taskIds: [TASK, TASK_2, TASK], status: 'DONE' } });

    expect(res.status).toBe(404);
    expect(findTasks).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: [TASK, TASK_2] }, projectId: PROJECT, archivedAt: null },
    }));
    expect(taskController.bulkUpdate).not.toHaveBeenCalled();
  });

  it('restoring looks for deleted tasks', async () => {
    await send('POST', `${bulk}/restore`, { json: { taskIds: [TASK, TASK_2] } });

    expect(findTasks).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: [TASK, TASK_2] }, projectId: PROJECT, archivedAt: { not: null } },
    }));
  });

  it.each([
    ['PATCH',  bulk,              { taskIds: [TASK, TASK_2], priority: 'LOW' }],
    ['DELETE', bulk,              { taskIds: [TASK, TASK_2] }],
    ['POST',   `${bulk}/restore`, { taskIds: [TASK, TASK_2] }],
  ])('%s %s answers 403 to a MEMBER when one of the tasks is not theirs, and changes none', async (method, path, json) => {
    findMember.mockResolvedValue({ role: 'MEMBER' });
    findTasks.mockResolvedValue([mine, theirs]);

    const res = await send(method, path, { json });

    expect(res.status).toBe(403);
    expect(handlers().filter((handler) => handler.mock.calls.length)).toHaveLength(0);
  });

  it('lets a MEMBER change tasks they created or are assigned to', async () => {
    findMember.mockResolvedValue({ role: 'MEMBER' });
    findTasks.mockResolvedValue([mine, { creatorId: OTHER, assignees: [{ userId: USER }] }]);

    const res = await send('PATCH', bulk, { json: { taskIds: [TASK, TASK_2], status: 'IN_PROGRESS' } });

    expect(res.status).toBe(200);
    expect(taskController.bulkUpdate).toHaveBeenCalled();
  });

  it('lets an ADMIN change anyone\'s tasks', async () => {
    findMember.mockResolvedValue({ role: 'ADMIN' });
    findTasks.mockResolvedValue([theirs, theirs]);

    const res = await send('DELETE', bulk, { json: { taskIds: [TASK, TASK_2] } });

    expect(res.status).toBe(200);
    expect(taskController.bulkDelete).toHaveBeenCalled();
  });
});
