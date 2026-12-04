import http from 'http';
import { AddressInfo } from 'net';
import express, { NextFunction, Request, Response } from 'express';
import myTasksRoutes from '../routes/my-tasks.routes';
import { taskRepository } from '../repositories/task.repository';

const USER = '66666666-6666-4666-8666-666666666666';

jest.mock('../repositories/task.repository');
jest.mock('../middlewares/auth.middleware', () => ({
  authenticate: (req: { auth?: unknown }, _res: unknown, next: () => void) => {
    req.auth = { sub: '66666666-6666-4666-8666-666666666666', email: 'user@test.dev' };
    next();
  },
}));

let server: http.Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use('/tasks', myTasksRoutes);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => { res.status(500).json({ message: err.message }); });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => jest.clearAllMocks());

describe('GET /tasks?assignee=me', () => {
  it('lists the open tasks assigned to whoever asks', async () => {
    (taskRepository.findOpenAssignedTo as jest.Mock).mockResolvedValue([{ id: 't1', title: 'Mía' }]);

    const res = await fetch(`${base}/tasks?assignee=me`);

    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: unknown }).data).toEqual([{ id: 't1', title: 'Mía' }]);
    expect(taskRepository.findOpenAssignedTo).toHaveBeenCalledWith(USER);
  });

  it.each([
    ['without assignee', ''],
    ['for someone else', `?assignee=${USER}`],
    ['with assignee repeated', '?assignee=me&assignee=me'],
  ])('answers 422 %s, without reading anything', async (_case, query) => {
    const res = await fetch(`${base}/tasks${query}`);

    expect(res.status).toBe(422);
    expect(taskRepository.findOpenAssignedTo).not.toHaveBeenCalled();
  });
});
