import { prisma } from '../config/database.config';
import { projectRepository } from '../repositories/project.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/database.config', () => ({
  prisma: { project: { create: jest.fn(), update: jest.fn() } },
}));

const PROJECT = '11111111-1111-4111-8111-111111111111';
const nested  = { members: { create: [{ role: 'OWNER', user: { connect: { email: 'victima@test.dev' } } }] } };

// ── Tests ──────────────────────────────────────────────────────────────
describe('projectRepository', () => {
  it('create copies only the project columns, whatever object it receives', async () => {
    await projectRepository.create({ name: 'Web', description: 'd', slug: 'web-1', ...nested } as never);

    expect(prisma.project.create).toHaveBeenCalledWith({ data: { name: 'Web', description: 'd', slug: 'web-1' } });
  });

  it('update copies only name and description', async () => {
    await projectRepository.update(PROJECT, { name: 'Nuevo', slug: 'robado', ...nested } as never);

    expect(prisma.project.update).toHaveBeenCalledWith({
      where: { id: PROJECT },
      data:  { name: 'Nuevo', description: undefined },
    });
  });
});
