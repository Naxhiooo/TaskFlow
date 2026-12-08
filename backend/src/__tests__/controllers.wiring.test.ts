import { Request, Response, NextFunction } from 'express';
import { projectController } from '../controllers/project.controller';
import { activityController } from '../controllers/activity.controller';
import { projectService } from '../services/project.service';
import { activityRepository } from '../repositories/activity.repository';
import { userRepository } from '../repositories/user.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../services/project.service');
jest.mock('../repositories/activity.repository');
jest.mock('../repositories/user.repository');

const PROJECT = '11111111-1111-4111-8111-111111111111';
const USER    = '66666666-6666-4666-8666-666666666666';

const call = async (
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
  req: Partial<Request>,
) => {
  const status = jest.fn();
  const json   = jest.fn();
  const res    = { status, json } as unknown as Response;
  status.mockReturnValue(res);
  const next = jest.fn();
  await handler({ params: {}, query: {}, ...req } as Request, res, next);
  return { json, next };
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('projectController.getById', () => {
  it('passes who is asking, so pending invitations are only shown to ADMIN/OWNER', async () => {
    (projectService.getById as jest.Mock).mockResolvedValue({ id: PROJECT });

    await call(projectController.getById, { params: { projectId: PROJECT }, auth: { sub: USER, email: 'u@test.dev' } });

    expect(projectService.getById).toHaveBeenCalledWith(PROJECT, USER);
  });
});

describe('activityController.getByProject', () => {
  it('leaves invitees addresses out of the feed', async () => {
    (activityRepository.findByProject as jest.Mock).mockResolvedValue([
      { action: 'member.invited', userId: USER, metadata: { email: 'invitada@test.dev', role: 'MEMBER' } },
      { action: 'task.created', userId: USER, metadata: { title: 'Tarea' } },
    ]);
    (activityRepository.countByProject as jest.Mock).mockResolvedValue(2);
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: USER, name: 'Ana', avatarUrl: null });

    const { json } = await call(activityController.getByProject, { params: { projectId: PROJECT } });

    const items = json.mock.calls[0][0].data.items;
    expect(items[0].metadata).toEqual({ role: 'MEMBER' });
    expect(items[1].metadata).toEqual({ title: 'Tarea' });
  });

  it('reads only the entries about one task when asked: its history', async () => {
    (activityRepository.findByProject as jest.Mock).mockResolvedValue([]);
    (activityRepository.countByProject as jest.Mock).mockResolvedValue(0);
    const TASK = '33333333-3333-4333-8333-333333333333';

    await call(activityController.getByProject, { params: { projectId: PROJECT }, query: { entityId: TASK, page: '2', limit: '10' } });

    expect(activityRepository.findByProject).toHaveBeenCalledWith(PROJECT, 10, 10, TASK);
    expect(activityRepository.countByProject).toHaveBeenCalledWith(PROJECT, TASK);
  });
});
