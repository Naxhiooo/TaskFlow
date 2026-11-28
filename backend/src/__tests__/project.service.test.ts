import { projectService } from '../services/project.service';
import { projectRepository } from '../repositories/project.repository';
import { activityRepository } from '../repositories/activity.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/project.repository');
jest.mock('../repositories/activity.repository');
jest.mock('../repositories/user.repository');
jest.mock('../repositories/invitation.repository');
jest.mock('../services/email.service');
jest.mock('../services/notification.service');

const PROJECT = '11111111-1111-4111-8111-111111111111';

// What an attacker can put in the body: relation fields that Prisma would run as nested writes, and
// columns that are not editable.
const injected = {
  id:      '00000000-0000-4000-8000-000000000000',
  slug:    'robado',
  members: {
    create: [{ role: 'MEMBER', user: { connect: { email: 'victima@test.dev' } } }],
    update: { where: {}, data: { user: { update: { passwordHash: 'x', emailVerified: true } } } },
  },
  tasks: { connect: [{ id: '33333333-3333-4333-8333-333333333333' }] },
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('projectService.create', () => {
  beforeEach(() => {
    (projectRepository.create as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web' });
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web' });
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
  });

  it('only passes name, description and the generated slug to the repository', async () => {
    await projectService.create('user-1', { name: 'Web', description: 'Sitio nuevo', ...injected } as never);

    expect(projectRepository.create).toHaveBeenCalledWith({
      name: 'Web', description: 'Sitio nuevo', slug: expect.any(String),
    });
    expect((projectRepository.create as jest.Mock).mock.calls[0][0].slug).not.toBe('robado');
  });
});

describe('projectService.update', () => {
  beforeEach(() => {
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web' });
    (projectRepository.update as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Nuevo' });
    (activityRepository.create as jest.Mock).mockResolvedValue(undefined);
  });

  it('only writes and logs the editable fields', async () => {
    await projectService.update(PROJECT, 'user-1', { name: 'Nuevo', ...injected } as never);

    expect(projectRepository.update).toHaveBeenCalledWith(PROJECT, { name: 'Nuevo' });
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'project.updated', metadata: { name: 'Nuevo' },
    }));
  });

  it('can clear the description', async () => {
    await projectService.update(PROJECT, 'user-1', { description: null });

    expect(projectRepository.update).toHaveBeenCalledWith(PROJECT, { description: null });
  });
});
