import { Role } from '@prisma/client';
import { projectRepository } from '../repositories/project.repository';
import { userRepository } from '../repositories/user.repository';
import { invitationRepository } from '../repositories/invitation.repository';
import { activityRepository } from '../repositories/activity.repository';
import { emailService } from './email.service';
import { notificationService } from './notification.service';
import { AppError } from '../middlewares/error.middleware';
import { generateSlug } from '../utils/slug.utils';
import { ICreateProjectDto, IUpdateProjectDto, IInviteMemberDto } from '../interfaces/project.interface';

// Invitations grant MEMBER or ADMIN, never OWNER. Older invitations could still carry OWNER (the role
// used to be taken from the request as is): those join as MEMBER.
const grantedRole = (role: Role): Role => (role === Role.OWNER ? Role.MEMBER : role);

export const projectService = {
  getByUser: (userId: string) =>
    projectRepository.findByUserId(userId),

  /** With `requesterId`, pending invitations (the invitees' addresses) are only shown to ADMIN/OWNER. */
  getById: async (id: string, requesterId?: string) => {
    const project = await projectRepository.findById(id);
    if (!project) throw new AppError('Project not found', 404);
    if (requesterId !== undefined) {
      const role = project.members.find((m) => m.userId === requesterId)?.role;
      if (role !== Role.OWNER && role !== Role.ADMIN) return { ...project, invitations: [] };
    }
    return project;
  },

  create: async (userId: string, dto: ICreateProjectDto) => {
    const slug = generateSlug(dto.name);
    const project = await projectRepository.create({ name: dto.name, description: dto.description, slug });
    await projectRepository.addMember(project.id, userId, Role.OWNER);
    await activityRepository.create({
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
    await activityRepository.create({
      action: 'project.updated', projectId: id,
      userId, entityId: id, entityType: 'project',
      metadata: { ...changes },
    });
    return updated;
  },

  delete: async (id: string) => {
    await projectService.getById(id);
    return projectRepository.delete(id);
  },

  inviteMember: async (projectId: string, inviterId: string, dto: IInviteMemberDto) => {
    const role = dto.role ?? Role.MEMBER;
    if (role !== Role.MEMBER && role !== Role.ADMIN) throw new AppError('Solo se puede invitar como MEMBER o ADMIN.', 400);
    if (role === Role.ADMIN) {
      const inviterMembership = await projectRepository.findMember(projectId, inviterId);
      if (inviterMembership?.role !== Role.OWNER) {
        throw new AppError('Solo el dueño del proyecto puede invitar administradores.', 403);
      }
    }

    const user = await userRepository.findByEmail(dto.email);
    if (!user) throw new AppError('No existe ningún usuario con ese correo.', 404);

    const existing = await projectRepository.findMember(projectId, user.id);
    if (existing) throw new AppError('Este usuario ya es miembro del proyecto.', 409);

    const pendingInvite = await invitationRepository.findPendingByEmail(dto.email);
    if (pendingInvite?.projectId === projectId) throw new AppError('Ya hay una invitación pendiente para este correo.', 409);

    const project  = await projectRepository.findById(projectId);
    const inviter  = await userRepository.findById(inviterId);

    const invitation = await invitationRepository.create(projectId, dto.email, role);
    await emailService.sendInvitationEmail(dto.email, inviter!.name, project!.name, invitation.token);

    await notificationService.send({
      userId: user.id, type: 'project.invited',
      title: `Invitación a "${project!.name}"`,
      body:  `${inviter!.name} te invitó como ${role}`,
      projectId,
      metadata: { invitationId: invitation.id, projectName: project!.name, role },
    });

    // The invitee is identified by entityId; their address stays out of the feed every member can read.
    await activityRepository.create({
      action: 'member.invited', projectId,
      userId: inviterId, entityId: user.id, entityType: 'member',
      metadata: { role },
    });

    // The token stays in the invitee's email: it is the secret of the invitation link.
    const { token: _token, ...publicInvitation } = invitation;
    return publicInvitation;
  },

  acceptInvitation: async (token: string, userId: string) => {
    const invitation = await invitationRepository.findByToken(token);
    if (!invitation || invitation.status !== 'PENDING') throw new AppError('Invitación no válida o ya utilizada.', 400);
    if (invitation.expiresAt < new Date()) throw new AppError('La invitación ha expirado.', 400);

    const user = await userRepository.findById(userId);
    if (!user || user.email !== invitation.email) throw new AppError('Esta invitación no corresponde a tu cuenta.', 403);

    const existing = await projectRepository.findMember(invitation.projectId, userId);
    if (existing) {
      await invitationRepository.updateStatus(invitation.id, 'ACCEPTED');
      return { projectId: invitation.projectId };
    }

    await projectRepository.addMember(invitation.projectId, userId, grantedRole(invitation.role));
    await invitationRepository.updateStatus(invitation.id, 'ACCEPTED');
    await activityRepository.create({
      action: 'member.joined', projectId: invitation.projectId,
      userId, entityId: userId, entityType: 'member',
      metadata: { email: user.email },
    });

    // Notify project owners/admins
    const project = await projectRepository.findById(invitation.projectId);
    if (project) {
      const managers = project.members.filter(
        (m) => (m.role === 'OWNER' || m.role === 'ADMIN') && m.userId !== userId
      );
      for (const m of managers) {
        await notificationService.send({
          userId: m.userId, type: 'member.joined',
          title: `${user.name} aceptó tu invitación`,
          body:  `Ahora es miembro de "${project.name}"`,
          projectId: invitation.projectId,
        });
      }
    }

    return { projectId: invitation.projectId };
  },

  declineInvitation: async (token: string, userId: string) => {
    const invitation = await invitationRepository.findByToken(token);
    if (!invitation || invitation.status !== 'PENDING') throw new AppError('Invitación no válida o ya utilizada.', 400);

    const user = await userRepository.findById(userId);
    if (!user || user.email !== invitation.email) throw new AppError('Esta invitación no corresponde a tu cuenta.', 403);

    await invitationRepository.updateStatus(invitation.id, 'DECLINED');
    return { projectId: invitation.projectId };
  },

  acceptInvitationById: async (invitationId: string, userId: string) => {
    const invitation = await invitationRepository.findById(invitationId);
    if (!invitation || invitation.status !== 'PENDING') throw new AppError('Invitación no válida o ya utilizada.', 400);
    if (invitation.expiresAt < new Date()) throw new AppError('La invitación ha expirado.', 400);

    const user = await userRepository.findById(userId);
    if (!user || user.email !== invitation.email) throw new AppError('Esta invitación no corresponde a tu cuenta.', 403);

    const existing = await projectRepository.findMember(invitation.projectId, userId);
    if (existing) {
      await invitationRepository.updateStatus(invitation.id, 'ACCEPTED');
      return { projectId: invitation.projectId };
    }

    await projectRepository.addMember(invitation.projectId, userId, grantedRole(invitation.role));
    await invitationRepository.updateStatus(invitation.id, 'ACCEPTED');
    await activityRepository.create({
      action: 'member.joined', projectId: invitation.projectId,
      userId, entityId: userId, entityType: 'member',
      metadata: { email: user.email },
    });

    const project = await projectRepository.findById(invitation.projectId);
    if (project) {
      const managers = project.members.filter(
        (m) => (m.role === 'OWNER' || m.role === 'ADMIN') && m.userId !== userId
      );
      for (const m of managers) {
        await notificationService.send({
          userId: m.userId, type: 'member.joined',
          title: `${user.name} aceptó tu invitación`,
          body:  `Ahora es miembro de "${project.name}"`,
          projectId: invitation.projectId,
        });
      }
    }

    return { projectId: invitation.projectId };
  },

  declineInvitationById: async (invitationId: string, userId: string) => {
    const invitation = await invitationRepository.findById(invitationId);
    if (!invitation || invitation.status !== 'PENDING') throw new AppError('Invitación no válida o ya utilizada.', 400);

    const user = await userRepository.findById(userId);
    if (!user || user.email !== invitation.email) throw new AppError('Esta invitación no corresponde a tu cuenta.', 403);

    await invitationRepository.updateStatus(invitation.id, 'DECLINED');
    return { projectId: invitation.projectId };
  },

  removeMember: async (projectId: string, removerId: string, userId: string) => {
    const member = await projectRepository.findMember(projectId, userId);
    if (!member) throw new AppError('Member not found', 404);
    if (member.role === Role.OWNER) throw new AppError('Cannot remove project owner', 400);

    const user = await userRepository.findById(userId);
    if (!user) throw new AppError('Member not found', 404);

    await projectRepository.removeMember(projectId, userId, user.email);
    await activityRepository.create({
      action: 'member.removed', projectId,
      userId: removerId, entityId: userId, entityType: 'member', metadata: { name: user.name },
    });
  },
};
