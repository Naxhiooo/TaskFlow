import { Prisma, Role } from '@prisma/client';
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

  it('only passes name, description and the generated slug to the repository, with its owner', async () => {
    await projectService.create('user-1', { name: 'Web', description: 'Sitio nuevo', ...injected } as never);

    // The repository adds the owner in the same write: a project never exists without one.
    expect(projectRepository.create).toHaveBeenCalledWith({
      name: 'Web', description: 'Sitio nuevo', slug: expect.any(String),
    }, 'user-1');
    expect((projectRepository.create as jest.Mock).mock.calls[0][0].slug).not.toBe('robado');
  });

  it('creates the project even when its activity entry cannot be saved', async () => {
    (activityRepository.create as jest.Mock).mockRejectedValueOnce(new Error('Mongo down'));

    await expect(projectService.create('user-1', { name: 'Web' })).resolves.toEqual({ id: PROJECT, name: 'Web' });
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
  const invitee  = { id: 'user-7', email: 'nueva@test.dev', name: 'Nueva', emailVerified: true };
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

  it('answers like an invitation already pending when another one was created at the same moment', async () => {
    // The partial unique index on pending invitations rejects the second insert.
    (invitationRepository.create as jest.Mock).mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '5.22.0' }),
    );

    await expect(projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email }))
      .rejects.toThrow(new AppError('Ya hay una invitación pendiente para este correo.', 409));
    expect(emailService.sendInvitationEmail).not.toHaveBeenCalled();
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('invites as MEMBER by default and does not return the token', async () => {
    const result = await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(invitationRepository.create).toHaveBeenCalledWith(PROJECT, invitee.email, Role.MEMBER);
    expect(result).not.toHaveProperty('token');
    expect(result).toEqual(expect.objectContaining({ id: 'inv-1', email: invitee.email, role: Role.MEMBER }));
  });

  it('keeps the invitee address, and whether it has an account, out of the activity feed', async () => {
    await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'member.invited', entityId: 'inv-1', metadata: { role: Role.MEMBER },
    }));
  });

  it('invites an address without an account, and answers exactly as for one with an account', async () => {
    const withAccount = await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });
    (userRepository.findByEmail as jest.Mock).mockResolvedValue(null);
    jest.clearAllMocks();
    (projectRepository.findMember as jest.Mock).mockImplementation(async (_projectId: string, userId: string) =>
      (roleOf[userId] ? { userId, role: roleOf[userId] } : null));

    const withoutAccount = await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(Object.keys(withoutAccount).sort()).toEqual(Object.keys(withAccount).sort());
    expect(withoutAccount).toEqual(expect.objectContaining({ id: 'inv-1', email: invitee.email, emailSent: true }));
    // A link to create the account, instead of one to join; there is nobody to notify yet.
    expect(emailService.sendInvitationEmail).toHaveBeenCalledWith(invitee.email, 'Dueña', 'Web', 'secreto', { hasAccount: false });
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('treats an account never verified as no account', async () => {
    (userRepository.findByEmail as jest.Mock).mockResolvedValue({ ...invitee, emailVerified: false });

    await projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email });

    expect(emailService.sendInvitationEmail).toHaveBeenCalledWith(invitee.email, 'Dueña', 'Web', 'secreto', { hasAccount: false });
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('refuses to invite someone who is already a member (the inviter sees the members anyway)', async () => {
    roleOf[invitee.id] = Role.MEMBER;
    try {
      await expect(projectService.inviteMember(PROJECT, ADMIN_ID, { email: invitee.email }))
        .rejects.toThrow(new AppError('Este usuario ya es miembro del proyecto.', 409));
      expect(invitationRepository.create).not.toHaveBeenCalled();
    } finally {
      delete roleOf[invitee.id];
    }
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
    expect(emailService.sendInvitationEmail).toHaveBeenCalledWith(invitee.email, 'Dueña', 'Web', 'secreto', { hasAccount: true });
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

describe('projectService.acceptInvitation and acceptInvitationById', () => {
  const invitation = {
    id: 'inv-1', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000),
    email: 'nueva@test.dev', projectId: PROJECT, role: Role.MEMBER, project: { archivedAt: null },
  };
  const members = [
    { userId: 'owner-1', role: Role.OWNER }, { userId: 'admin-1', role: Role.ADMIN }, { userId: 'member-1', role: Role.MEMBER },
  ];

  beforeEach(() => {
    (invitationRepository.findById as jest.Mock).mockResolvedValue(invitation);
    (invitationRepository.findByToken as jest.Mock).mockResolvedValue(invitation);
    (invitationRepository.accept as jest.Mock).mockResolvedValue('joined');
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'user-7', email: 'nueva@test.dev', name: 'Nueva' });
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web', members });
  });

  it('joins as MEMBER when an older invitation still says OWNER', async () => {
    (invitationRepository.findById as jest.Mock).mockResolvedValue({ ...invitation, role: Role.OWNER });

    await projectService.acceptInvitationById('inv-1', 'user-7');

    expect(invitationRepository.accept).toHaveBeenCalledWith('inv-1', PROJECT, 'user-7', Role.MEMBER);
  });

  it.each([
    ['its link', () => projectService.acceptInvitation('secreto', 'user-7')],
    ['the bell', () => projectService.acceptInvitationById('inv-1', 'user-7')],
  ])('accepts it and joins in one step from %s, logs it and tells the managers', async (_from, accept) => {
    await expect(accept()).resolves.toEqual({ projectId: PROJECT });

    expect(invitationRepository.accept).toHaveBeenCalledWith('inv-1', PROJECT, 'user-7', Role.MEMBER);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'member.joined', entityId: 'user-7' }));
    expect((notificationService.send as jest.Mock).mock.calls.map(([n]) => n.userId)).toEqual(['owner-1', 'admin-1']);
  });

  it('refuses an invitation accepted, declined or cancelled meanwhile, and tells nobody', async () => {
    (invitationRepository.accept as jest.Mock).mockResolvedValue('gone');

    await expect(projectService.acceptInvitationById('inv-1', 'user-7'))
      .rejects.toThrow(new AppError('Invitación no válida o ya utilizada.', 400));
    expect(activityRepository.create).not.toHaveBeenCalled();
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('accepts it quietly for someone who was a member already', async () => {
    (invitationRepository.accept as jest.Mock).mockResolvedValue('member');

    await expect(projectService.acceptInvitationById('inv-1', 'user-7')).resolves.toEqual({ projectId: PROJECT });
    expect(activityRepository.create).not.toHaveBeenCalled();
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('refuses an invitation for another address', async () => {
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'user-8', email: 'otra@test.dev', name: 'Otra' });

    await expect(projectService.acceptInvitationById('inv-1', 'user-8')).rejects.toMatchObject({ statusCode: 403 });
    expect(invitationRepository.accept).not.toHaveBeenCalled();
  });

  it('still joins when the managers cannot be told', async () => {
    (projectRepository.findById as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));

    await expect(projectService.acceptInvitationById('inv-1', 'user-7')).resolves.toEqual({ projectId: PROJECT });
    expect(invitationRepository.accept).toHaveBeenCalled();
  });
});

/** Who is a member of the project, and as what, as projectRepository.findMember reports it. */
const withRoles = (roles: Record<string, Role>) =>
  (projectRepository.findMember as jest.Mock).mockImplementation(async (_projectId: string, userId: string) =>
    (roles[userId] ? { userId, role: roles[userId] } : null));

describe('projectService.removeMember', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    withRoles({ 'owner-1': Role.OWNER, 'admin-1': Role.ADMIN, 'admin-2': Role.ADMIN, 'member-1': Role.MEMBER });
    (userRepository.findById as jest.Mock).mockImplementation(async (id: string) => ({ id, email: `${id}@test.dev`, name: id }));
  });

  it('lets an ADMIN remove a MEMBER, and only the owner remove an ADMIN', async () => {
    await expect(projectService.removeMember(PROJECT, 'admin-1', 'admin-2'))
      .rejects.toThrow(new AppError('Solo el dueño del proyecto puede quitar a un administrador.', 403));
    expect(projectRepository.removeMember).not.toHaveBeenCalled();

    await projectService.removeMember(PROJECT, 'admin-1', 'member-1');
    await projectService.removeMember(PROJECT, 'owner-1', 'admin-2');
    expect((projectRepository.removeMember as jest.Mock).mock.calls.map((c) => c[1])).toEqual(['member-1', 'admin-2']);
  });

  it('never removes the owner', async () => {
    await expect(projectService.removeMember(PROJECT, 'admin-1', 'owner-1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('removes the membership through the repository, with the address of their pending invitations', async () => {
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'member-1', email: 'ex@test.dev' });

    await projectService.removeMember(PROJECT, 'owner-1', 'member-1');

    expect(projectRepository.removeMember).toHaveBeenCalledWith(PROJECT, 'member-1', 'ex@test.dev');
  });

  it('takes their open connections out of the project\'s room, and updates the cards they were on', async () => {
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

describe('projectService.leave', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    withRoles({ 'owner-1': Role.OWNER, 'member-1': Role.MEMBER });
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'member-1', email: 'ex@test.dev', name: 'Ex' });
    (taskRepository.idsAssignedTo as jest.Mock).mockResolvedValue(['task-1']);
  });

  it('lets a member leave as if removed: assignments, pending invitations and open connections go', async () => {
    await projectService.leave(PROJECT, 'member-1');

    expect(projectRepository.removeMember).toHaveBeenCalledWith(PROJECT, 'member-1', 'ex@test.dev');
    expect(realtime.removeFromProject).toHaveBeenCalledWith(PROJECT, 'member-1');
    expect(realtime.tasksChanged).toHaveBeenCalledWith(PROJECT, ['task-1']);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'member.left', userId: 'member-1' }));
  });

  it('asks the owner to hand the project over first', async () => {
    await expect(projectService.leave(PROJECT, 'owner-1')).rejects.toMatchObject({ statusCode: 400 });
    expect(projectRepository.removeMember).not.toHaveBeenCalled();
  });
});

describe('projectService.changeMemberRole', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    withRoles({ 'owner-1': Role.OWNER, 'member-1': Role.MEMBER });
    (projectRepository.updateMemberRole as jest.Mock).mockResolvedValue({ userId: 'member-1', role: Role.ADMIN });
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web' });
    (userRepository.findById as jest.Mock).mockImplementation(async (id: string) => ({ id, name: id === 'owner-1' ? 'Dueña' : 'Beto' }));
  });

  it('makes a member an ADMIN, logs it and tells them', async () => {
    await projectService.changeMemberRole(PROJECT, 'owner-1', 'member-1', Role.ADMIN);

    expect(projectRepository.updateMemberRole).toHaveBeenCalledWith(PROJECT, 'member-1', Role.ADMIN);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'member.role_changed', entityId: 'member-1', metadata: { name: 'Beto', from: Role.MEMBER, to: Role.ADMIN },
    }));
    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'member-1', type: 'member.role_changed', body: 'Dueña te hizo administrador del proyecto',
    }));
  });

  it('changes the role even when the entry and the notice fail afterwards', async () => {
    (userRepository.findById as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));

    await expect(projectService.changeMemberRole(PROJECT, 'owner-1', 'member-1', Role.ADMIN))
      .resolves.toEqual({ userId: 'member-1', role: Role.ADMIN });
  });

  it('changes nothing when the member already has that role', async () => {
    await projectService.changeMemberRole(PROJECT, 'owner-1', 'member-1', Role.MEMBER);

    expect(projectRepository.updateMemberRole).not.toHaveBeenCalled();
    expect(notificationService.send).not.toHaveBeenCalled();
  });

  it('never touches the OWNER role: that takes a transfer', async () => {
    await expect(projectService.changeMemberRole(PROJECT, 'owner-1', 'owner-1', Role.ADMIN)).rejects.toMatchObject({ statusCode: 400 });
    await expect(projectService.changeMemberRole(PROJECT, 'owner-1', 'member-1', Role.OWNER)).rejects.toMatchObject({ statusCode: 400 });
    await expect(projectService.changeMemberRole(PROJECT, 'owner-1', 'nobody', Role.ADMIN)).rejects.toMatchObject({ statusCode: 404 });
    expect(projectRepository.updateMemberRole).not.toHaveBeenCalled();
  });
});

describe('projectService.transferOwnership', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    withRoles({ 'owner-1': Role.OWNER, 'member-1': Role.MEMBER });
    (projectRepository.transferOwnership as jest.Mock).mockResolvedValue(true);
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web' });
    (userRepository.findById as jest.Mock).mockImplementation(async (id: string) => ({ id, name: id === 'owner-1' ? 'Dueña' : 'Beto' }));
  });

  it('hands the project over (the owner stays as ADMIN, in the repository), logs it and tells the new owner', async () => {
    await projectService.transferOwnership(PROJECT, 'owner-1', 'member-1');

    expect(projectRepository.transferOwnership).toHaveBeenCalledWith(PROJECT, 'owner-1', 'member-1');
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'project.transferred', entityId: 'member-1' }));
    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({ userId: 'member-1', type: 'project.transferred' }));
  });

  it('refuses to hand it to oneself or to someone outside the project', async () => {
    await expect(projectService.transferOwnership(PROJECT, 'owner-1', 'owner-1')).rejects.toMatchObject({ statusCode: 400 });
    await expect(projectService.transferOwnership(PROJECT, 'owner-1', 'nobody')).rejects.toMatchObject({ statusCode: 404 });
    expect(projectRepository.transferOwnership).not.toHaveBeenCalled();
  });

  it('answers 409, and tells nobody, when the ownership changed meanwhile', async () => {
    (projectRepository.transferOwnership as jest.Mock).mockResolvedValue(false);

    await expect(projectService.transferOwnership(PROJECT, 'owner-1', 'member-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(notificationService.send).not.toHaveBeenCalled();
  });
});

describe('projectService.delete and restore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web ', members: [], invitations: [] });
    (projectRepository.archive as jest.Mock).mockResolvedValue({ id: PROJECT, archivedAt: new Date('2026-12-04T10:00:00Z') });
  });

  it('archives the project once its name is typed again, and says when it will be purged', async () => {
    const result = await projectService.delete(PROJECT, 'owner-1', '  Web');

    expect(projectRepository.archive).toHaveBeenCalledWith(PROJECT);
    expect(projectRepository.delete).not.toHaveBeenCalled();
    expect(realtime.closeProject).toHaveBeenCalledWith(PROJECT);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'project.archived' }));
    expect(result).toEqual({ id: PROJECT, archivedAt: new Date('2026-12-04T10:00:00Z'), purgeAt: new Date('2027-01-03T10:00:00Z') });
  });

  it.each([['another name', 'Otro'], ['no name', undefined], ['the name with other capitals', 'web']])(
    'archives nothing with %s', async (_case, typed) => {
      await expect(projectService.delete(PROJECT, 'owner-1', typed))
        .rejects.toThrow(new AppError('Escribe el nombre exacto del proyecto para confirmar.', 400));
      expect(projectRepository.archive).not.toHaveBeenCalled();
    },
  );

  it('restores it, and logs it', async () => {
    (projectRepository.restore as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web', archivedAt: null });

    await projectService.restore(PROJECT, 'owner-1');

    expect(projectRepository.restore).toHaveBeenCalledWith(PROJECT);
    expect(activityRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'project.restored' }));
  });

  it('lists the owner\'s deleted projects with the day each will be purged', async () => {
    (projectRepository.findArchivedOwnedBy as jest.Mock).mockResolvedValue([
      { id: 'p1', name: 'Viejo', description: null, archivedAt: new Date('2026-12-01T00:00:00Z') },
    ]);

    expect(await projectService.getArchived('owner-1')).toEqual([
      { id: 'p1', name: 'Viejo', description: null, archivedAt: new Date('2026-12-01T00:00:00Z'), purgeAt: new Date('2026-12-31T00:00:00Z') },
    ]);
  });

  it('refuses invitations to a deleted project', async () => {
    (invitationRepository.findById as jest.Mock).mockResolvedValue({
      id: 'inv-1', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000), email: 'x@test.dev', projectId: PROJECT,
      project: { archivedAt: new Date() },
    });

    await expect(projectService.acceptInvitationById('inv-1', 'user-7')).rejects.toThrow(new AppError('Ese proyecto fue eliminado.', 400));
    expect(invitationRepository.accept).not.toHaveBeenCalled();
  });
});

describe('projectService.previewInvitation', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the project, the address and the role of a pending invitation', async () => {
    (invitationRepository.findByToken as jest.Mock).mockResolvedValue({
      email: 'nueva@test.dev', role: Role.ADMIN, status: 'PENDING', expiresAt: new Date(Date.now() + 60_000), project: { name: 'Web' },
    });

    expect(await projectService.previewInvitation('secreto'))
      .toEqual({ email: 'nueva@test.dev', projectName: 'Web', role: Role.ADMIN, expired: false });
  });

  it('answers 404 to an invitation that is no longer pending', async () => {
    (invitationRepository.findByToken as jest.Mock).mockResolvedValue({ status: 'ACCEPTED', project: { name: 'Web' } });

    await expect(projectService.previewInvitation('secreto')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('projectService.notifyPendingInvitations', () => {
  beforeEach(() => jest.clearAllMocks());

  it('notifies each invitation waiting for the address, once', async () => {
    (invitationRepository.findActiveForEmail as jest.Mock).mockResolvedValue([
      { id: 'inv-1', projectId: 'p1', role: Role.MEMBER, project: { name: 'Web' } },
      { id: 'inv-2', projectId: 'p2', role: Role.OWNER, project: { name: 'Móvil' } },
    ]);
    (notificationRepository.existsForInvitation as jest.Mock).mockImplementation(async (id: string) => id === 'inv-1');

    await projectService.notifyPendingInvitations('user-7', 'nueva@test.dev');

    expect(invitationRepository.findActiveForEmail).toHaveBeenCalledWith('nueva@test.dev');
    expect(notificationService.send).toHaveBeenCalledTimes(1);
    // An old invitation that carried OWNER grants MEMBER.
    expect(notificationService.send).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-7', type: 'project.invited', projectId: 'p2',
      metadata: { invitationId: 'inv-2', projectName: 'Móvil', role: Role.MEMBER },
    }));
  });

  it('never fails the activation that calls it', async () => {
    (invitationRepository.findActiveForEmail as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));

    await expect(projectService.notifyPendingInvitations('user-7', 'nueva@test.dev')).resolves.toBeUndefined();
  });
});

describe('projectService.cancelInvitation and resendInvitation', () => {
  const pending = { id: 'inv-1', token: 'secreto', projectId: PROJECT, email: 'nueva@test.dev', role: Role.MEMBER, status: 'PENDING' };

  beforeEach(() => {
    (invitationRepository.findPendingInProject as jest.Mock).mockResolvedValue(pending);
    (projectRepository.findMember as jest.Mock).mockResolvedValue({ role: Role.ADMIN });
    (userRepository.findByEmail as jest.Mock).mockResolvedValue({ id: 'user-7', emailVerified: true });
    (projectRepository.findById as jest.Mock).mockResolvedValue({ id: PROJECT, name: 'Web' });
    (userRepository.findById as jest.Mock).mockResolvedValue({ id: 'admin-1', name: 'Ana' });
    (emailService.sendInvitationEmail as jest.Mock).mockResolvedValue(undefined);
    (invitationRepository.extend as jest.Mock).mockResolvedValue({ ...pending, expiresAt: new Date() });
    (invitationRepository.cancel as jest.Mock).mockResolvedValue(true);
  });

  it('cancelling deletes the invitation and the notification that offered it, in one step', async () => {
    await projectService.cancelInvitation(PROJECT, 'admin-1', 'inv-1');

    expect(invitationRepository.findPendingInProject).toHaveBeenCalledWith('inv-1', PROJECT);
    expect(invitationRepository.cancel).toHaveBeenCalledWith('inv-1');
  });

  it('answers 404 for an invitation that is not pending in this project', async () => {
    (invitationRepository.findPendingInProject as jest.Mock).mockResolvedValue(null);

    await expect(projectService.cancelInvitation(PROJECT, 'admin-1', 'inv-x')).rejects.toMatchObject({ statusCode: 404 });
    await expect(projectService.resendInvitation(PROJECT, 'admin-1', 'inv-x')).rejects.toMatchObject({ statusCode: 404 });
    expect(invitationRepository.cancel).not.toHaveBeenCalled();
  });

  it('answers 404 when it was accepted or declined while cancelling it', async () => {
    (invitationRepository.cancel as jest.Mock).mockResolvedValue(false);

    await expect(projectService.cancelInvitation(PROJECT, 'admin-1', 'inv-1'))
      .rejects.toThrow(new AppError('Esa invitación ya no está pendiente.', 404));
  });

  it('lets only the owner cancel or resend an invitation as ADMIN', async () => {
    (invitationRepository.findPendingInProject as jest.Mock).mockResolvedValue({ ...pending, role: Role.ADMIN });

    await expect(projectService.cancelInvitation(PROJECT, 'admin-1', 'inv-1')).rejects.toMatchObject({ statusCode: 403 });
    await expect(projectService.resendInvitation(PROJECT, 'admin-1', 'inv-1')).rejects.toMatchObject({ statusCode: 403 });
    expect(invitationRepository.cancel).not.toHaveBeenCalled();
    expect(emailService.sendInvitationEmail).not.toHaveBeenCalled();
  });

  it('resending sends the same link again, then gives it another 7 days, and never returns the token', async () => {
    const result = await projectService.resendInvitation(PROJECT, 'admin-1', 'inv-1');

    expect(emailService.sendInvitationEmail).toHaveBeenCalledWith('nueva@test.dev', 'Ana', 'Web', 'secreto', { hasAccount: true });
    expect(invitationRepository.extend).toHaveBeenCalledWith('inv-1');
    expect(result).not.toHaveProperty('token');
  });

  it('a resend whose email fails changes nothing and says so', async () => {
    (emailService.sendInvitationEmail as jest.Mock).mockRejectedValue(new Error('SMTP down'));

    await expect(projectService.resendInvitation(PROJECT, 'admin-1', 'inv-1')).rejects.toMatchObject({ statusCode: 502 });
    expect(invitationRepository.extend).not.toHaveBeenCalled();
  });
});
