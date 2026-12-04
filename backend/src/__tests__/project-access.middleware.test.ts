import { Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../config/database.config';
import {
  requireArchivedTaskAccess, requireProjectAccess, requirePermission, requireTaskAccess, requireTaskInProject,
} from '../middlewares/project-access.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/database.config', () => ({
  prisma: {
    projectMember: { findUnique: jest.fn() },
    task:          { findFirst: jest.fn() },
  },
}));

const findMember = prisma.projectMember.findUnique as jest.Mock;
const findTask   = prisma.task.findFirst as jest.Mock;

const PROJECT = '11111111-1111-4111-8111-111111111111';
const TASK    = '33333333-3333-4333-8333-333333333333';
const USER    = '66666666-6666-4666-8666-666666666666';
const OTHER   = '77777777-7777-4777-8777-777777777777';

type Middleware = (req: Request, res: Response, next: NextFunction) => void;
type Outcome = { next: boolean; error?: unknown; status?: number };

/** Runs a middleware and resolves once it calls next() or sends a response. */
const run = (middleware: Middleware, params: Record<string, string>) =>
  new Promise<Outcome>((resolve) => {
    const req = { params, auth: { sub: USER, email: 'user@test.dev' } } as unknown as Request;
    const status = jest.fn();
    const res = { status, json: jest.fn() } as unknown as Response;
    status.mockImplementation(() => res);
    (res.json as jest.Mock).mockImplementation(() => {
      resolve({ next: false, status: status.mock.calls[0]?.[0] });
      return res;
    });
    middleware(req, res, ((error?: unknown) => resolve({ next: true, error })) as NextFunction);
  });

// ── Tests ──────────────────────────────────────────────────────────────
describe('requireProjectAccess', () => {
  it('answers 404 to a malformed project ID without querying the database', async () => {
    const out = await run(requireProjectAccess(), { projectId: '\u0000' });

    expect(out.status).toBe(404);
    expect(findMember).not.toHaveBeenCalled();
  });

  it('answers 403 to someone who is not a member', async () => {
    findMember.mockResolvedValue(null);

    const out = await run(requireProjectAccess(), { projectId: PROJECT });

    expect(out.status).toBe(403);
    expect(findMember).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId_userId: { projectId: PROJECT, userId: USER } } }));
  });

  it('answers 404 for a deleted (archived) project, unless the route restores it', async () => {
    findMember.mockResolvedValue({ role: Role.OWNER, project: { archivedAt: new Date() } });

    expect((await run(requireProjectAccess(), { projectId: PROJECT })).status).toBe(404);
    expect(await run(requireProjectAccess(Role.OWNER, { allowArchived: true }), { projectId: PROJECT }))
      .toEqual({ next: true, error: undefined });
  });

  it('answers 403 when the role is below the required one', async () => {
    findMember.mockResolvedValue({ role: Role.MEMBER });

    const out = await run(requireProjectAccess(Role.ADMIN), { projectId: PROJECT });

    expect(out.status).toBe(403);
  });

  it('lets members through', async () => {
    findMember.mockResolvedValue({ role: Role.MEMBER });

    const out = await run(requireProjectAccess(), { projectId: PROJECT });

    expect(out).toEqual({ next: true, error: undefined });
  });

  it('passes database errors to the error handler instead of leaving the promise rejected', async () => {
    const failure = new Error('connection lost');
    findMember.mockRejectedValue(failure);

    const out = await run(requireProjectAccess(), { projectId: PROJECT });

    expect(out).toEqual({ next: true, error: failure });
  });
});

describe('requirePermission', () => {
  it('asks for the role the permission table gives the action', async () => {
    findMember.mockResolvedValue({ role: Role.MEMBER });
    expect((await run(requirePermission('label.manage'), { projectId: PROJECT })).status).toBe(403);

    findMember.mockResolvedValue({ role: Role.ADMIN });
    expect(await run(requirePermission('label.manage'), { projectId: PROJECT })).toEqual({ next: true, error: undefined });
    expect((await run(requirePermission('project.transfer'), { projectId: PROJECT })).status).toBe(403);
  });
});

describe('requireTaskInProject', () => {
  it('looks the task up together with the project in the URL', async () => {
    findTask.mockResolvedValue({ creatorId: USER, assignees: [] });

    const out = await run(requireTaskInProject, { projectId: PROJECT, taskId: TASK });

    expect(out).toEqual({ next: true, error: undefined });
    expect(findTask).toHaveBeenCalledWith(expect.objectContaining({ where: { id: TASK, projectId: PROJECT, archivedAt: null } }));
  });

  it('answers 404 when the task is not part of the project', async () => {
    findTask.mockResolvedValue(null);

    const out = await run(requireTaskInProject, { projectId: PROJECT, taskId: TASK });

    expect(out.status).toBe(404);
  });

  it('answers 404 to a malformed task ID without querying the database', async () => {
    const out = await run(requireTaskInProject, { projectId: PROJECT, taskId: '\u0000' });

    expect(out.status).toBe(404);
    expect(findTask).not.toHaveBeenCalled();
  });

  it('passes database errors to the error handler', async () => {
    const failure = new Error('connection lost');
    findTask.mockRejectedValue(failure);

    const out = await run(requireTaskInProject, { projectId: PROJECT, taskId: TASK });

    expect(out).toEqual({ next: true, error: failure });
  });
});

describe('requireTaskAccess', () => {
  it('answers 404 to an OWNER when the task is not part of the project', async () => {
    // ADMIN and OWNER used to skip the task lookup, so any task ID went through.
    findMember.mockResolvedValue({ role: Role.OWNER });
    findTask.mockResolvedValue(null);

    const out = await run(requireTaskAccess, { projectId: PROJECT, taskId: TASK });

    expect(out.status).toBe(404);
    expect(findTask).toHaveBeenCalledWith(expect.objectContaining({ where: { id: TASK, projectId: PROJECT, archivedAt: null } }));
  });

  it('restoring looks only among the project\'s deleted tasks, with the same rule', async () => {
    findMember.mockResolvedValue({ role: Role.MEMBER });
    findTask.mockResolvedValue({ creatorId: OTHER, assignees: [] });

    const out = await run(requireArchivedTaskAccess, { taskId: TASK, projectId: PROJECT });

    expect(findTask).toHaveBeenCalledWith(expect.objectContaining({ where: { id: TASK, projectId: PROJECT, archivedAt: { not: null } } }));
    expect(out.status).toBe(403);
  });

  it('lets an ADMIN modify any task of the project', async () => {
    findMember.mockResolvedValue({ role: Role.ADMIN });
    findTask.mockResolvedValue({ creatorId: OTHER, assignees: [] });

    const out = await run(requireTaskAccess, { projectId: PROJECT, taskId: TASK });

    expect(out).toEqual({ next: true, error: undefined });
  });

  it('answers 403 to a MEMBER who neither created the task nor is assigned to it', async () => {
    findMember.mockResolvedValue({ role: Role.MEMBER });
    findTask.mockResolvedValue({ creatorId: OTHER, assignees: [{ userId: OTHER }] });

    const out = await run(requireTaskAccess, { projectId: PROJECT, taskId: TASK });

    expect(out.status).toBe(403);
  });

  it('lets a MEMBER modify a task assigned to them', async () => {
    findMember.mockResolvedValue({ role: Role.MEMBER });
    findTask.mockResolvedValue({ creatorId: OTHER, assignees: [{ userId: USER }] });

    const out = await run(requireTaskAccess, { projectId: PROJECT, taskId: TASK });

    expect(out).toEqual({ next: true, error: undefined });
  });

  it('answers 403 to someone who is not a member, before looking at the task', async () => {
    findMember.mockResolvedValue(null);

    const out = await run(requireTaskAccess, { projectId: PROJECT, taskId: TASK });

    expect(out.status).toBe(403);
    expect(findTask).not.toHaveBeenCalled();
  });

  it('answers 404 to a malformed task ID without querying the database', async () => {
    const out = await run(requireTaskAccess, { projectId: PROJECT, taskId: '%00' });

    expect(out.status).toBe(404);
    expect(findMember).not.toHaveBeenCalled();
    expect(findTask).not.toHaveBeenCalled();
  });

  it('passes database errors to the error handler', async () => {
    const failure = new Error('connection lost');
    findMember.mockResolvedValue({ role: Role.OWNER });
    findTask.mockRejectedValue(failure);

    const out = await run(requireTaskAccess, { projectId: PROJECT, taskId: TASK });

    expect(out).toEqual({ next: true, error: failure });
  });
});
