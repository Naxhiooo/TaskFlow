import { Request, Response, NextFunction } from 'express';
import { labelController } from '../controllers/label.controller';
import { labelRepository } from '../repositories/label.repository';
import { taskRepository } from '../repositories/task.repository';
import { realtime } from '../services/realtime.service';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/label.repository');
jest.mock('../repositories/task.repository');
jest.mock('../services/realtime.service');

const PROJECT = '11111111-1111-4111-8111-111111111111';
const TASK    = '33333333-3333-4333-8333-333333333333';
const LABEL   = '44444444-4444-4444-8444-444444444444';

type Handler = 'update' | 'delete' | 'addToTask' | 'removeFromTask';

const call = async (handler: Handler, params: Record<string, string>, body: unknown = {}) => {
  const req = { params: { projectId: PROJECT, ...params }, body } as unknown as Request;
  const status = jest.fn();
  const res = { status, json: jest.fn() } as unknown as Response;
  status.mockImplementation(() => res);
  const next = jest.fn() as jest.Mock & NextFunction;
  await labelController[handler](req, res, next);
  return { res, next };
};

const expectNotFound = (next: jest.Mock) => {
  const error = next.mock.calls[0]?.[0];
  expect(error).toBeInstanceOf(AppError);
  expect(error.statusCode).toBe(404);
};

const withLabel = (label: unknown) => (labelRepository.findById as jest.Mock).mockResolvedValue(label);
const withTask  = (task: unknown)  => (taskRepository.findById as jest.Mock).mockResolvedValue(task);

// ── Tests ──────────────────────────────────────────────────────────────
describe('labelController — label from another project', () => {
  beforeEach(() => {
    withLabel(null);
    withTask({ id: TASK, projectId: PROJECT });
  });

  it('does not rename it', async () => {
    const { next } = await call('update', { labelId: LABEL }, { name: 'renombrada', color: '#000000' });

    expectNotFound(next);
    expect(labelRepository.findById).toHaveBeenCalledWith(LABEL, PROJECT);
    expect(labelRepository.update).not.toHaveBeenCalled();
  });

  it('does not delete it', async () => {
    const { next } = await call('delete', { labelId: LABEL });

    expectNotFound(next);
    expect(labelRepository.delete).not.toHaveBeenCalled();
  });

  it('does not put it on a task', async () => {
    const { next } = await call('addToTask', { labelId: LABEL, taskId: TASK });

    expectNotFound(next);
    expect(labelRepository.addToTask).not.toHaveBeenCalled();
  });

  it('can still be taken off a task of this project, scoped by the task', async () => {
    // Labels attached before they were scoped to the project must stay removable.
    const { next } = await call('removeFromTask', { labelId: LABEL, taskId: TASK });

    expect(next).not.toHaveBeenCalled();
    expect(labelRepository.removeFromTask).toHaveBeenCalledWith(TASK, LABEL, PROJECT);
  });

  it('answers 404 to a malformed label ID without querying the database', async () => {
    const { next } = await call('update', { labelId: '\u0000' }, { name: 'x', color: '#000000' });
    const removal  = await call('removeFromTask', { labelId: '\u0000', taskId: TASK });

    expectNotFound(next);
    expectNotFound(removal.next);
    expect(labelRepository.findById).not.toHaveBeenCalled();
    expect(labelRepository.removeFromTask).not.toHaveBeenCalled();
  });
});

describe('labelController — task from another project', () => {
  beforeEach(() => {
    withLabel({ id: LABEL, projectId: PROJECT });
    withTask(null);
  });

  it('does not label it', async () => {
    const { next } = await call('addToTask', { labelId: LABEL, taskId: TASK });

    expectNotFound(next);
    expect(taskRepository.findById).toHaveBeenCalledWith(TASK, PROJECT);
    expect(labelRepository.addToTask).not.toHaveBeenCalled();
  });

  it('does not remove its labels', async () => {
    const { next } = await call('removeFromTask', { labelId: LABEL, taskId: TASK });

    expectNotFound(next);
    expect(labelRepository.removeFromTask).not.toHaveBeenCalled();
  });
});

describe('labelController — label and task of the project in the URL', () => {
  beforeEach(() => {
    withLabel({ id: LABEL, projectId: PROJECT });
    withTask({ id: TASK, projectId: PROJECT });
  });

  it('updates the label through its project', async () => {
    const { next } = await call('update', { labelId: LABEL }, { name: 'nueva', color: '#123456' });

    expect(next).not.toHaveBeenCalled();
    expect(labelRepository.update).toHaveBeenCalledWith(LABEL, PROJECT, 'nueva', '#123456');
  });

  it('deletes the label through its project', async () => {
    await call('delete', { labelId: LABEL });

    expect(labelRepository.delete).toHaveBeenCalledWith(LABEL, PROJECT);
  });

  it('adds and removes the label on the task', async () => {
    await call('addToTask', { labelId: LABEL, taskId: TASK });
    await call('removeFromTask', { labelId: LABEL, taskId: TASK });

    expect(labelRepository.addToTask).toHaveBeenCalledWith(TASK, LABEL);
    expect(labelRepository.removeFromTask).toHaveBeenCalledWith(TASK, LABEL, PROJECT);
  });

  it('sends the task to the open boards after its labels change', async () => {
    await call('addToTask', { labelId: LABEL, taskId: TASK });
    await call('removeFromTask', { labelId: LABEL, taskId: TASK });

    expect((realtime.tasksChanged as jest.Mock).mock.calls).toEqual([[PROJECT, [TASK]], [PROJECT, [TASK]]]);
  });

  it('sends the tasks that carry a label after it is renamed or deleted, read before deleting it', async () => {
    (labelRepository.taskIdsWith as jest.Mock).mockResolvedValue([TASK]);

    await call('update', { labelId: LABEL }, { name: 'nueva', color: '#123456' });
    await call('delete', { labelId: LABEL });

    expect((realtime.tasksChanged as jest.Mock).mock.calls).toEqual([[PROJECT, [TASK]], [PROJECT, [TASK]]]);
    expect((labelRepository.taskIdsWith as jest.Mock).mock.invocationCallOrder[1])
      .toBeLessThan((labelRepository.delete as jest.Mock).mock.invocationCallOrder[0]);
  });

  it('answers 200 when the link is already gone', async () => {
    (labelRepository.removeFromTask as jest.Mock).mockResolvedValue({ count: 0 });

    const { res, next } = await call('removeFromTask', { labelId: LABEL, taskId: TASK });

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
