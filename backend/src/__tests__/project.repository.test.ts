import { prisma } from '../config/database.config';
import { projectRepository } from '../repositories/project.repository';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/database.config', () => ({
  prisma: {
    project:       { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
    projectMember:     { findMany: jest.fn(), delete: jest.fn() },
    projectInvitation: { updateMany: jest.fn() },
    taskAssignee:      { deleteMany: jest.fn() },
    $transaction:      jest.fn(),
  },
}));

const PROJECT = '11111111-1111-4111-8111-111111111111';
const USER    = '66666666-6666-4666-8666-666666666666';
const OTHER   = '77777777-7777-4777-8777-777777777777';
const nested  = { members: { create: [{ role: 'OWNER', user: { connect: { email: 'victima@test.dev' } } }] } };

// ── Tests ──────────────────────────────────────────────────────────────
describe('projectRepository', () => {
  it('create copies only the project columns, whatever object it receives, and adds its owner in the same write', async () => {
    await projectRepository.create({ name: 'Web', description: 'd', slug: 'web-1', ...nested } as never, USER);

    expect(prisma.project.create).toHaveBeenCalledWith({
      data: { name: 'Web', description: 'd', slug: 'web-1', members: { create: { userId: USER, role: 'OWNER' } } },
    });
  });

  it('update copies only name and description', async () => {
    await projectRepository.update(PROJECT, { name: 'Nuevo', slug: 'robado', ...nested } as never);

    expect(prisma.project.update).toHaveBeenCalledWith({
      where: { id: PROJECT },
      data:  { name: 'Nuevo', description: undefined },
    });
  });

  it('never loads the token of pending invitations', async () => {
    await projectRepository.findById(PROJECT);

    const { include } = (prisma.project.findUnique as jest.Mock).mock.calls[0][0];
    expect(include.invitations.select).toEqual(expect.objectContaining({ id: true, email: true, role: true }));
    expect(include.invitations.select).not.toHaveProperty('token');
  });

  it('removing a member also drops their assignments and pending invitations, in one transaction', async () => {
    (prisma.taskAssignee.deleteMany as jest.Mock).mockReturnValue('borrar-asignaciones');
    (prisma.projectInvitation.updateMany as jest.Mock).mockReturnValue('rechazar-invitaciones');
    (prisma.projectMember.delete as jest.Mock).mockReturnValue('borrar-membresia');

    await projectRepository.removeMember(PROJECT, USER, 'ex@test.dev');

    expect(prisma.taskAssignee.deleteMany).toHaveBeenCalledWith({ where: { userId: USER, task: { projectId: PROJECT } } });
    expect(prisma.projectInvitation.updateMany).toHaveBeenCalledWith({
      where: { projectId: PROJECT, email: 'ex@test.dev', status: 'PENDING' }, data: { status: 'DECLINED' },
    });
    expect(prisma.projectMember.delete).toHaveBeenCalledWith({ where: { projectId_userId: { projectId: PROJECT, userId: USER } } });
    expect(prisma.$transaction).toHaveBeenCalledWith(['borrar-asignaciones', 'rechazar-invitaciones', 'borrar-membresia']);
  });

  it('filterMemberIds keeps only the members, and skips the query for an empty list', async () => {
    (prisma.projectMember.findMany as jest.Mock).mockResolvedValue([{ userId: USER }]);

    await expect(projectRepository.filterMemberIds(PROJECT, [])).resolves.toEqual([]);
    expect(prisma.projectMember.findMany).not.toHaveBeenCalled();

    await expect(projectRepository.filterMemberIds(PROJECT, [USER, OTHER])).resolves.toEqual([USER]);
    expect(prisma.projectMember.findMany).toHaveBeenCalledWith({
      where: { projectId: PROJECT, userId: { in: [USER, OTHER] } }, select: { userId: true },
    });
  });
});
