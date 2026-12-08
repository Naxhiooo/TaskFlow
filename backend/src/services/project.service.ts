import { Prisma, Role } from '@prisma/client';
import { projectRepository } from '../repositories/project.repository';
import { userRepository } from '../repositories/user.repository';
import { invitationRepository } from '../repositories/invitation.repository';
import { activityLog } from './activity.service';
import { emailService } from './email.service';
import { notificationService } from './notification.service';
import { realtime } from './realtime.service';
import { taskRepository } from '../repositories/task.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { logger } from '../utils/logger.utils';
import { afterSave } from '../utils/after-save.utils';
import { AppError } from '../middlewares/error.middleware';
import { generateSlug } from '../utils/slug.utils';
import { can, outranks } from '../config/permissions';
import { purgeDate } from '../config/archive';
import { ICreateProjectDto, IUpdateProjectDto, IInviteMemberDto } from '../interfaces/project.interface';

// Invitations grant MEMBER or ADMIN, never OWNER. Older invitations could still carry OWNER (the role
// used to be taken from the request as is): those join as MEMBER.
const grantedRole = (role: Role): Role => (role === Role.OWNER ? Role.MEMBER : role);

const ROLE_NAMES: Record<Role, string> = { OWNER: 'dueño', ADMIN: 'administrador', MEMBER: 'miembro' };

const PENDING_INVITATION = 'Ya hay una invitación pendiente para este correo.';

/**
 * Two invitations sent at the same moment both pass the check for a pending one: the database keeps only one pending
 * invitation per project and address (a partial unique index), and the other one gets the answer of that check.
 */
const createInvitation = async (projectId: string, email: string, role: Role) => {
  try {
    return await invitationRepository.create(projectId, email, role);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new AppError(PENDING_INVITATION, 409);
    throw err;
  }
};

/**
 * The invitation stands without the email (someone with an account also sees it in their notifications, and an
 * ADMIN can send it again): a failed send is reported, and does not fail the request. Someone without an
 * account (or with one never verified) gets a link to create one instead of a link to join. Unlike the account
 * emails, it goes out during the request and not through the email queue: the answer tells the inviter whether it
 * went out (emailSent), and sending it again answers whether it did this time.
 */
const sendInvitationEmail = async (
  email: string, inviterName: string, projectName: string, token: string, hasAccount: boolean,
): Promise<boolean> => {
  try {
    await emailService.sendInvitationEmail(email, inviterName, projectName, token, { hasAccount });
    return true;
  } catch (err) {
    logger.error('Invitation email failed', err);
    return false;
  }
};

/** Whether the address belongs to an account that can sign in (verified, or made with Google or GitHub). */
const hasActiveAccount = async (email: string): Promise<boolean> =>
  !!(await userRepository.findByEmail(email))?.emailVerified;

/** Invitations are managed below one's own role: only the owner manages ADMIN invitations, as only they send them. */
const assertCanManageInvitation = async (projectId: string, actorId: string, role: Role): Promise<void> => {
  const actor = await projectRepository.findMember(projectId, actorId);
  if (!outranks(actor?.role, role)) throw new AppError('Solo el dueño del proyecto puede gestionar invitaciones de administrador.', 403);
};

/**
 * Takes someone out of the project: their assignments go (those cards stop showing them on every open board),
 * their pending invitations to it are declined, and their open connections stop getting its changes.
 */
const dropMember = async (projectId: string, user: { id: string; email: string }): Promise<void> => {
  const assigned = await taskRepository.idsAssignedTo(user.id, projectId);
  await projectRepository.removeMember(projectId, user.id, user.email);
  realtime.removeFromProject(projectId, user.id);
  await realtime.tasksChanged(projectId, assigned);
};

const INVALID_INVITATION = 'Invitación no válida o ya utilizada.';

/**
 * The invitee joins the project with the role the invitation grants. Accepting it and joining go together
 * (invitationRepository.accept): an invitation accepted, declined or cancelled meanwhile is no longer valid, and one
 * accepted twice at the same moment joins once. Its managers hear of it after that.
 */
const joinByInvitation = async (invitation: Awaited<ReturnType<typeof invitationRepository.findById>>, userId: string) => {
  if (!invitation || invitation.status !== 'PENDING') throw new AppError(INVALID_INVITATION, 400);
  if (invitation.expiresAt < new Date()) throw new AppError('La invitación ha expirado.', 400);
  if (invitation.project?.archivedAt) throw new AppError('Ese proyecto fue eliminado.', 400);

  const user = await userRepository.findById(userId);
  if (!user || user.email !== invitation.email) throw new AppError('Esta invitación no corresponde a tu cuenta.', 403);

  const { projectId } = invitation;
  const outcome = await invitationRepository.accept(invitation.id, projectId, userId, grantedRole(invitation.role));
  if (outcome === 'gone') throw new AppError(INVALID_INVITATION, 400);
  if (outcome === 'member') return { projectId };

  await activityLog.record({
    action: 'member.joined', projectId,
    userId, entityId: userId, entityType: 'member',
    metadata: { email: user.email },
  });
  await afterSave('Joined notifications', async () => {
    const project = await projectRepository.findById(projectId);
    const managers = (project?.members ?? []).filter(
      (m) => (m.role === Role.OWNER || m.role === Role.ADMIN) && m.userId !== userId,
    );
    for (const m of managers) {
      await notificationService.send({
        userId: m.userId, type: 'member.joined',
        title: `${user.name} aceptó tu invitación`,
        body:  `Ahora es miembro de "${project!.name}"`,
        projectId,
      });
    }
  });
  return { projectId };
};

export const projectService = {
  getByUser: (userId: string) =>
    projectRepository.findByUserId(userId),

  /** With `requesterId`, pending invitations (the invitees' addresses) are only shown to ADMIN/OWNER. */
  getById: async (id: string, requesterId?: string) => {
    const project = await projectRepository.findById(id);
    if (!project) throw new AppError('Project not found', 404);
    if (requesterId !== undefined) {
      const role = project.members.find((m) => m.userId === requesterId)?.role;
      if (!can(role, 'member.manage')) return { ...project, invitations: [] };
    }
    return project;
  },

  create: async (userId: string, dto: ICreateProjectDto) => {
    const slug = generateSlug(dto.name);
    const project = await projectRepository.create({ name: dto.name, description: dto.description, slug }, userId);
    await activityLog.record({
      action: 'project.created', projectId: project.id,
      userId, entityId: project.id, entityType: 'project',
      metadata: { name: project.name },
    });
    return projectRepository.findById(project.id);
  },

  update: async (id: string, userId: string, dto: IUpdateProjectDto) => {
    await projectService.getById(id);
    // Only the editable fields, so the activity log never stores anything else sent with the request.
    const changes: IUpdateProjectDto = {
      ...(dto.name        !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
    };
    const updated = await projectRepository.update(id, changes);
    await activityLog.record({
      action: 'project.updated', projectId: id,
      userId, entityId: id, entityType: 'project',
      metadata: { ...changes },
    });
    return updated;
  },

  /**
   * Deleting a project archives it, once its owner types its name again: it disappears for every member, the
   * owner can restore it, and the daily purge removes it with everything in it ARCHIVE_RETENTION_DAYS later.
   */
  delete: async (id: string, userId: string, confirmName: unknown) => {
    const project = await projectService.getById(id);
    if (typeof confirmName !== 'string' || confirmName.trim() !== project.name.trim()) {
      throw new AppError('Escribe el nombre exacto del proyecto para confirmar.', 400);
    }
    const { archivedAt } = await projectRepository.archive(id);
    realtime.closeProject(id);
    await activityLog.record({
      action: 'project.archived', projectId: id,
      userId, entityId: id, entityType: 'project', metadata: { name: project.name },
    });
    return { id, archivedAt, purgeAt: purgeDate(archivedAt!) };
  },

  restore: async (id: string, userId: string) => {
    const project = await projectRepository.restore(id);
    await activityLog.record({
      action: 'project.restored', projectId: id,
      userId, entityId: id, entityType: 'project', metadata: { name: project.name },
    });
    return project;
  },

  /** The deleted projects the user owns, with the day the purge removes each. */
  getArchived: async (userId: string) =>
    (await projectRepository.findArchivedOwnedBy(userId)).map((project) => ({ ...project, purgeAt: purgeDate(project.archivedAt!) })),

  /**
   * Invites an address, whether or not it has an account, and answers the same either way: inviting does not
   * tell who uses TaskFlow. Someone without an account gets a link to create one, and joins when they verify
   * the address (authService.verifyEmail). Only the members are told apart, and the inviter sees them anyway.
   */
  inviteMember: async (projectId: string, inviterId: string, dto: IInviteMemberDto) => {
    const role = dto.role ?? Role.MEMBER;
    if (role !== Role.MEMBER && role !== Role.ADMIN) throw new AppError('Solo se puede invitar como MEMBER o ADMIN.', 400);
    const inviterMembership = await projectRepository.findMember(projectId, inviterId);
    if (!outranks(inviterMembership?.role, role)) {
      throw new AppError('Solo el dueño del proyecto puede invitar administradores.', 403);
    }

    const user = await userRepository.findByEmail(dto.email);
    if (user && await projectRepository.findMember(projectId, user.id)) {
      throw new AppError('Este usuario ya es miembro del proyecto.', 409);
    }

    const pendingInvite = await invitationRepository.findActiveByProjectAndEmail(projectId, dto.email);
    if (pendingInvite) throw new AppError(PENDING_INVITATION, 409);
    // An expired invitation no longer blocks: the new one replaces it.
    await invitationRepository.deleteExpired(projectId, dto.email);

    const project  = await projectRepository.findById(projectId);
    const inviter  = await userRepository.findById(inviterId);

    const invitation = await createInvitation(projectId, dto.email, role);

    const hasAccount = !!user?.emailVerified;
    if (hasAccount) {
      await notificationService.send({
        userId: user!.id, type: 'project.invited',
        title: `Invitación a "${project!.name}"`,
        body:  `${inviter!.name} te invitó como ${role}`,
        projectId,
        metadata: { invitationId: invitation.id, projectName: project!.name, role },
      });
    }

    // The feed every member reads names the invitation, never the address nor whether it has an account.
    await activityLog.record({
      action: 'member.invited', projectId,
      userId: inviterId, entityId: invitation.id, entityType: 'member',
      metadata: { role },
    });

    const emailSent = await sendInvitationEmail(dto.email, inviter!.name, project!.name, invitation.token, hasAccount);

    // The token stays in the invitee's email: it is the secret of the invitation link.
    const { token: _token, ...publicInvitation } = invitation;
    return { ...publicInvitation, emailSent };
  },

  cancelInvitation: async (projectId: string, actorId: string, invitationId: string): Promise<void> => {
    const invitation = await invitationRepository.findPendingInProject(invitationId, projectId);
    if (!invitation) throw new AppError('Esa invitación ya no está pendiente.', 404);
    await assertCanManageInvitation(projectId, actorId, invitation.role);

    if (!(await invitationRepository.cancel(invitation.id))) throw new AppError('Esa invitación ya no está pendiente.', 404);
  },

  resendInvitation: async (projectId: string, actorId: string, invitationId: string) => {
    const invitation = await invitationRepository.findPendingInProject(invitationId, projectId);
    if (!invitation) throw new AppError('Esa invitación ya no está pendiente.', 404);
    await assertCanManageInvitation(projectId, actorId, invitation.role);

    const [project, actor, hasAccount] = await Promise.all([
      projectRepository.findById(projectId), userRepository.findById(actorId), hasActiveAccount(invitation.email),
    ]);
    if (!(await sendInvitationEmail(invitation.email, actor!.name, project!.name, invitation.token, hasAccount))) {
      throw new AppError('No se pudo enviar el correo. Inténtalo de nuevo en unos minutos.', 502);
    }

    const { token: _token, ...extended } = await invitationRepository.extend(invitation.id);
    return extended;
  },

  acceptInvitation: async (token: string, userId: string) =>
    joinByInvitation(await invitationRepository.findByToken(token), userId),

  declineInvitation: async (token: string, userId: string) => {
    const invitation = await invitationRepository.findByToken(token);
    if (!invitation || invitation.status !== 'PENDING') throw new AppError(INVALID_INVITATION, 400);

    const user = await userRepository.findById(userId);
    if (!user || user.email !== invitation.email) throw new AppError('Esta invitación no corresponde a tu cuenta.', 403);

    await invitationRepository.updateStatus(invitation.id, 'DECLINED');
    return { projectId: invitation.projectId };
  },

  acceptInvitationById: async (invitationId: string, userId: string) =>
    joinByInvitation(await invitationRepository.findById(invitationId), userId),

  declineInvitationById: async (invitationId: string, userId: string) => {
    const invitation = await invitationRepository.findById(invitationId);
    if (!invitation || invitation.status !== 'PENDING') throw new AppError(INVALID_INVITATION, 400);

    const user = await userRepository.findById(userId);
    if (!user || user.email !== invitation.email) throw new AppError('Esta invitación no corresponde a tu cuenta.', 403);

    await invitationRepository.updateStatus(invitation.id, 'DECLINED');
    return { projectId: invitation.projectId };
  },

  /** An ADMIN removes MEMBERs; only the OWNER removes an ADMIN; nobody removes the OWNER. */
  removeMember: async (projectId: string, removerId: string, userId: string) => {
    const member = await projectRepository.findMember(projectId, userId);
    if (!member) throw new AppError('Member not found', 404);
    if (member.role === Role.OWNER) throw new AppError('Cannot remove project owner', 400);

    const remover = await projectRepository.findMember(projectId, removerId);
    if (!outranks(remover?.role, member.role)) {
      throw new AppError('Solo el dueño del proyecto puede quitar a un administrador.', 403);
    }

    const user = await userRepository.findById(userId);
    if (!user) throw new AppError('Member not found', 404);

    await dropMember(projectId, user);
    await activityLog.record({
      action: 'member.removed', projectId,
      userId: removerId, entityId: userId, entityType: 'member', metadata: { name: user.name },
    });
  },

  /** Anyone but the owner leaves when they want; the owner hands the project over first. */
  leave: async (projectId: string, userId: string) => {
    const member = await projectRepository.findMember(projectId, userId);
    if (!member) throw new AppError('Member not found', 404);
    if (member.role === Role.OWNER) {
      throw new AppError('Eres el dueño del proyecto: transfiere la propiedad a otro miembro antes de salir.', 400);
    }

    const user = await userRepository.findById(userId);
    if (!user) throw new AppError('Member not found', 404);

    await dropMember(projectId, user);
    // The entry already names who left (its author).
    await activityLog.record({
      action: 'member.left', projectId,
      userId, entityId: userId, entityType: 'member', metadata: {},
    });
  },

  /** The owner makes a member an ADMIN or a MEMBER. The OWNER role changes hands only with transferOwnership. */
  changeMemberRole: async (projectId: string, actorId: string, userId: string, role: Role) => {
    if (role !== Role.MEMBER && role !== Role.ADMIN) throw new AppError('El rol debe ser MEMBER o ADMIN.', 400);

    const member = await projectRepository.findMember(projectId, userId);
    if (!member) throw new AppError('Member not found', 404);
    if (member.role === Role.OWNER) {
      throw new AppError('El dueño no cambia de rol así: transfiere la propiedad a otro miembro.', 400);
    }
    if (member.role === role) return member;

    const updated = await projectRepository.updateMemberRole(projectId, userId, role);
    await afterSave('Role change entry and notification', async () => {
      const [user, actor, project] = await Promise.all([
        userRepository.findById(userId), userRepository.findById(actorId), projectRepository.findById(projectId),
      ]);
      await activityLog.record({
        action: 'member.role_changed', projectId,
        userId: actorId, entityId: userId, entityType: 'member',
        metadata: { name: user?.name, from: member.role, to: role },
      });
      await notificationService.send({
        userId, type: 'member.role_changed',
        title: `Tu rol en "${project?.name}" cambió`,
        body:  `${actor?.name} te hizo ${ROLE_NAMES[role]} del proyecto`,
        projectId,
      });
    });
    return updated;
  },

  /** The owner hands the project over to another member and stays as ADMIN. */
  transferOwnership: async (projectId: string, ownerId: string, userId: string) => {
    if (userId === ownerId) throw new AppError('Ya eres el dueño de este proyecto.', 400);
    const member = await projectRepository.findMember(projectId, userId);
    if (!member) throw new AppError('Esa persona no es miembro del proyecto.', 404);

    if (!(await projectRepository.transferOwnership(projectId, ownerId, userId))) {
      throw new AppError('La propiedad del proyecto cambió mientras tanto. Recarga la página.', 409);
    }

    await afterSave('Transfer entry and notification', async () => {
      const [user, owner, project] = await Promise.all([
        userRepository.findById(userId), userRepository.findById(ownerId), projectRepository.findById(projectId),
      ]);
      await activityLog.record({
        action: 'project.transferred', projectId,
        userId: ownerId, entityId: userId, entityType: 'member', metadata: { name: user?.name },
      });
      await notificationService.send({
        userId, type: 'project.transferred',
        title: `Ahora eres dueño de "${project?.name}"`,
        body:  `${owner?.name} te transfirió la propiedad del proyecto`,
        projectId,
      });
    });
  },

  /**
   * What an invitation link shows before signing up: the project and the address it was sent to (the token is
   * the secret of that link). Only invitations still pending.
   */
  previewInvitation: async (token: string) => {
    const invitation = await invitationRepository.findByToken(token);
    if (!invitation || invitation.status !== 'PENDING' || invitation.project.archivedAt) {
      throw new AppError('Esta invitación ya no es válida.', 404);
    }
    return {
      email:       invitation.email,
      projectName: invitation.project.name,
      role:        grantedRole(invitation.role),
      expired:     invitation.expiresAt <= new Date(),
    };
  },

  /**
   * An account that becomes usable (verified, or created with Google or GitHub) gets a notification for each
   * invitation already waiting for its address, as if it had existed when they were sent. It follows the account's
   * activation: a failure is logged, and the account stays active.
   */
  notifyPendingInvitations: (userId: string, email: string): Promise<void> =>
    afterSave('Pending invitation notifications', async () => {
      const invitations = await invitationRepository.findActiveForEmail(email);
      for (const invitation of invitations) {
        if (await notificationRepository.existsForInvitation(invitation.id)) continue;
        const role = grantedRole(invitation.role);
        await notificationService.send({
          userId, type: 'project.invited',
          title: `Invitación a "${invitation.project.name}"`,
          body:  `Te invitaron como ${role}`,
          projectId: invitation.projectId,
          metadata: { invitationId: invitation.id, projectName: invitation.project.name, role },
        });
      }
    }),
};
