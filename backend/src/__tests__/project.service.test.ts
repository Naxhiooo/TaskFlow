import { Role } from '@prisma/client';
import { projectService } from '../services/project.service';
import { projectRepository } from '../repositories/project.repository';
import { activityRepository } from '../repositories/activity.repository';
import { userRepository } from '../repositories/user.repository';
import { invitationRepository } from '../repositories/invitation.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { emailService } from '../services/email.service';
import { notificationService } from '../services/notification.service';
import { realtime } from '../services/realtime.service';
import { taskRepository } from '../repositories/task.repository';
import { AppError } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../repositories/project.repository');
jest.mock('../repositories/activity.repository');
jest.mock('../repositories/user.repository');
jest.mock('../repositories/invitation.repository');
jest.mock('../repositories/notification.repository');
jest.mock('../services/email.service');
jest.mock('../services/notification.service');
jest.mock('../services/realtime.service');
jest.mock('../repositories/task.repository');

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

describe('projectService.inviteMember', () => {
  const OWNER_ID = 'owner-1';
  const ADMIN_ID = 'admin-1';
  const invitee  = { id: 'user-7', email: 'nueva@test.dev', name: 'Nueva' };
  const roleOf: Record<string, Role> = { [OWNER_ID]: Role.OWNER, [ADMIN_ID]: Role.ADMIN };

  beforeEach(() => {
    jest.clearAllMocks();
    (projectRepository.findMember as jest.Mock).mockImplementation(async (_projectId: string, userId: string) =>
      (roleOf[userId] ? { userId, role: roleOf[userId] } : null));
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(invitee);
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: OWNER_ID, name: 'Dueña' });
    (invitationRepository.findActiveByProjectAndEmail as jest.Mock).mockResolvedValue(null);
    (emailService.sendInvitationEmail as jest.Mock).mockResolvedValue(undefined);
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web', members: [] });
    (invitationRepository.create as jest.Mock).mockImplementation(async (projectId: string, email: string, role: Role) => ({
      id: 'inv-1', token: 'secreto', projectId, email, role, status: 'PENDING', expiresAt: new Date(), createdAt: new Date(),
    }));
  });

  it('never invites as OWNER', async () => {
    await expect(projectService.inviteMember(PROJECT, OWNER_ID, { email: invitee.email, role: Role.OWNER }))
      .rejects.toThrow(new AppError('Solo se puede invitar como MEMBER o ADMIN.', 400));
    expect(invitationRepository.create).not.toHaveBeenCalled();
  });

  it('lets only the owner invite an ADMIN', async () => {
    await expect(projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email, role: Role.ADMIN }))
      .rejects.toThrow(new AppError('Solo el dueño del proyecto puede invitar administradores.', 403));
    expect(invitationRepository.create).not.toHaveBeenCalled();

    await projectService.inviteMember(PROJECT, OWNER_ID, { email: invitee.email, role: Role.ADMIN });
    expect(invitationRepository.create).toHaveBeenCalledWith(PROJECT, invitee.email, Role.ADMIN);
  });

  it('invites as MEMBER by default and does not return the token', async () => {
    const result = await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(invitationRepository.create).toHaveBeenCalledWith(PROJECT, invitee.email, Role.MEMBER);
    expect(result).not.toHaveProperty('token');
    expect(result).toEqual(expect.objectContaining({ id: 'inv-1', email: invitee.email, role: Role.MEMBER }));
  });

  it('keeps the invitee address out of the activity feed', async () => {
    await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'member.invited', entityId: invitee.id, metadata: { role: Role.MEMBER },
    }));
  });

  it('only a pending, unexpired invitation to this project blocks a new one; expired ones are replaced', async () => {
    await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(invitationRepository.findActiveByProjectAndEmail).toHaveBeenCalledWith(PROJECT, invitee.email);
    expect(invitationRepository.deleteExpired).toHaveBeenCalledWith(PROJECT, invitee.email);

    (invitationRepository.findActiveByProjectAndEmail as jest.Mock).mockResolvedValue({ id: 'inv-0' });
    await expect(projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email }))
      .rejects.toThrow(new AppError('Ya hay una invitación pendiente para este correo.', 409));
  });

  it('keeps the invitation when the email fails: the invitee still gets it in their notifications', async () => {
    (emailService.sendInvitationEmail as jest.Mock).mockRejectedValue(new Error('SMTP down'));

    const result = await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(result).toEqual(expect.objectContaining({ id: 'inv-1', emailSent: false }));
    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({ userId: invitee.id, type: 'project.invited' }));
  });
});

describe('projectService.getById', () => {
  const project = {
    id: PROJECT, name: 'Web',
    members: [
      { userId: 'owner-1', role: Role.OWNER }, { userId: 'admin-1', role: Role.ADMIN }, { userId: 'member-1', role: Role.MEMBER },
    ],
    invitations: [{ id: 'inv-1', email: 'nueva@test.dev', role: Role.MEMBER }],
  };

  beforeEach(() => (projectRepository.findById as jest.Mock).mockResolvedValue(project));

  it('hides pending invitations from a MEMBER', async () => {
    const result = await projectService.getById(PROJECT, 'member-1');

    expect(result.invitations).toEqual([]);
    expect(result.members).toHaveLength(3);
  });

  it.each(['owner-1', 'admin-1'])('shows them to whoever manages members (%s)', async (userId) => {
    const result = await projectService.getById(PROJECT, userId);

    expect(result.invitations).toHaveLength(1);
  });
});

describe('projectService.acceptInvitationById', () => {
  it('joins as MEMBER when an older invitation still says OWNER', async () => {
    (invitationRepository.findById as jest.Mock).mockResolvedValue({
      id: 'inv-1', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000),
      email: 'nueva@test.dev', projectId: PROJECT, role: Role.OWNER,
    });
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'user-7', email: 'nueva@test.dev', name: 'Nueva' });
    (projectRepository.findMember as jest.Mock).mockResolvedValue(null);
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web', members: [] });

    await projectService.acceptInvitationById('inv-1', 'user-7');

    expect(projectRepository.addMember).toHaveBeenCalledWith(PROJECT, 'user-7', Role.MEMBER);
  });
});

describe('projectService.removeMember', () => {
  it('removes the membership through the repository, with the address of their pending invitations', async () => {
    (projectRepository.findMember as jest.Mock).mockResolvedValue({ userId: 'member-1', role: Role.MEMBER });
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'member-1', email: 'ex@test.dev' });

    await projectService.removeMember(PROJECT, 'owner-1', 'member-1');

    expect(projectRepository.removeMember).toHaveBeenCalledWith(PROJECT, 'member-1', 'ex@test.dev');
  });

  it('takes their open connections out of the project\'s room, and updates the cards they were on', async () => {
    (projectRepository.findMember as jest.Mock).mockResolvedValue({ userId: 'member-1', role: Role.MEMBER });
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'member-1', email: 'ex@test.dev' });
    (taskRepository.idsAssignedTo as jest.Mock).mockResolvedValue(['task-1', 'task-2']);

    await projectService.removeMember(PROJECT, 'owner-1', 'member-1');

    // The assignments are read before they are dropped.
    expect((taskRepository.idsAssignedTo as jest.Mock).mock.invocationCallOrder[0])
      .toBeLessThan((projectRepository.removeMember as jest.Mock).mock.invocationCallOrder[0]);
    expect(realtime.removeFromProject).toHaveBeenCalledWith(PROJECT, 'member-1');
    expect(realtime.tasksChanged).toHaveBeenCalledWith(PROJECT, ['task-1', 'task-2']);
  });
});

describe('projectService.cancelInvitation and resendInvitation', () => {
  const pending = { id: 'inv-1', token: 'secreto', projectId: PROJECT, email: 'nueva@test.dev', role: Role.MEMBER, status: 'PENDING' };

  beforeEach(() => {
    (invitationRepository.findPendingInProject as jest.Mock).mockResolvedValue(pending);
    (projectRepository.findMember as jest.Mock).mockResolvedValue({ role: Role.ADMIN });
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web' });
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'admin-1', name: 'Ana' });
    (emailService.sendInvitationEmail as jest.Mock).mockResolvedValue(undefined);
    (invitationRepository.extend as jest.Mock).mockResolvedValue({ ...pending, expiresAt: new Date() });
  });

  it('cancelling deletes the invitation and the notification that offered it', async () => {
    await projectService.cancelInvitation(PROJECT, 'admin-1', 'inv-1');

    expect(invitationRepository.findPendingInProject).toHaveBeenCalledWith('inv-1', PROJECT);
    expect(invitationRepository.delete).toHaveBeenCalledWith('inv-1');
    expect(notificationRepository.deleteForInvitation).toHaveBeenCalledWith('inv-1');
  });

  it('answers 404 for an invitation that is not pending in this project', async () => {
    (invitationRepository.findPendingInProject as jest.Mock).mockResolvedValue(null);

    await expect(projectService.cancelInvitation(PROJECT, 'admin-1', 'inv-x')).rejects.toMatchObject({ statusCode: 404 });
    await expect(projectService.resendInvitation(PROJECT, 'admin-1', 'inv-x')).rejects.toMatchObject({ statusCode: 404 });
    expect(invitationRepository.delete).not.toHaveBeenCalled();
  });

  it('lets only the owner cancel or resend an invitation as ADMIN', async () => {
    (invitationRepository.findPendingInProject as jest.Mock).mockResolvedValue({ ...pending, role: Role.ADMIN });

    await expect(projectService.cancelInvitation(PROJECT, 'admin-1', 'inv-1')).rejects.toMatchObject({ statusCode: 403 });
    await expect(projectService.resendInvitation(PROJECT, 'admin-1', 'inv-1')).rejects.toMatchObject({ statusCode: 403 });
    expect(invitationRepository.delete).not.toHaveBeenCalled();
    expect(emailService.sendInvitationEmail).not.toHaveBeenCalled();
  });

  it('resending sends the same link again, then gives it another 7 days, and never returns the token', async () => {
    const result = await projectService.resendInvitation(PROJECT, 'admin-1', 'inv-1');

    expect(emailService.sendInvitationEmail).toHaveBeenCalledWith('nueva@test.dev', 'Ana', 'Web', 'secreto');
    expect(invitationRepository.extend).toHaveBeenCalledWith('inv-1');
    expect(result).not.toHaveProperty('token');
  });

  it('a resend whose email fails changes nothing and says so', async () => {
    (emailService.sendInvitationEmail as jest.Mock).mockRejectedValue(new Error('SMTP down'));

    await expect(projectService.resendInvitation(PROJECT, 'admin-1', 'inv-1')).rejects.toMatchObject({ statusCode: 502 });
    expect(invitationRepository.extend).not.toHaveBeenCalled();
  });
});
