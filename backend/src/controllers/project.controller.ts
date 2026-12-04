import { Request, Response, NextFunction } from 'express';
import { projectService } from '../services/project.service';
import { sendSuccess, sendCreated } from '../utils/response.utils';

export const projectController = {
  getAll: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projects = await projectService.getByUser(req.auth!.sub);
      sendSuccess(res, projects, 'Projects retrieved');
    } catch (err) { next(err); }
  },

  getById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await projectService.getById(req.params['projectId'], req.auth!.sub);
      sendSuccess(res, project, 'Project retrieved');
    } catch (err) { next(err); }
  },

  create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, description } = req.body;
      const project = await projectService.create(req.auth!.sub, { name, description });
      sendCreated(res, project, 'Project created');
    } catch (err) { next(err); }
  },

  update: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, description } = req.body;
      const project = await projectService.update(req.params['projectId'], req.auth!.sub, { name, description });
      sendSuccess(res, project, 'Project updated');
    } catch (err) { next(err); }
  },

  delete: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const archived = await projectService.delete(req.params['projectId'], req.auth!.sub, req.body.confirmName);
      sendSuccess(res, archived, 'Project archived');
    } catch (err) { next(err); }
  },

  restore: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await projectService.restore(req.params['projectId'], req.auth!.sub);
      sendSuccess(res, project, 'Project restored');
    } catch (err) { next(err); }
  },

  getArchived: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projects = await projectService.getArchived(req.auth!.sub);
      sendSuccess(res, projects, 'Archived projects');
    } catch (err) { next(err); }
  },

  inviteMember: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const member = await projectService.inviteMember(req.params['projectId'], req.auth!.sub, req.body);
      sendCreated(res, member, 'Member invited');
    } catch (err) { next(err); }
  },

  cancelInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await projectService.cancelInvitation(req.params['projectId'], req.auth!.sub, req.params['invitationId']);
      sendSuccess(res, null, 'Invitation cancelled');
    } catch (err) { next(err); }
  },

  resendInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const invitation = await projectService.resendInvitation(req.params['projectId'], req.auth!.sub, req.params['invitationId']);
      sendSuccess(res, invitation, 'Invitation sent again');
    } catch (err) { next(err); }
  },

  changeMemberRole: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const member = await projectService.changeMemberRole(req.params['projectId'], req.auth!.sub, req.params['userId'], req.body.role);
      sendSuccess(res, member, 'Member role changed');
    } catch (err) { next(err); }
  },

  transferOwnership: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await projectService.transferOwnership(req.params['projectId'], req.auth!.sub, req.body.userId);
      sendSuccess(res, null, 'Ownership transferred');
    } catch (err) { next(err); }
  },

  leave: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await projectService.leave(req.params['projectId'], req.auth!.sub);
      sendSuccess(res, null, 'Left the project');
    } catch (err) { next(err); }
  },

  previewInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const invitation = await projectService.previewInvitation(req.body.token);
      sendSuccess(res, invitation, 'Invitation');
    } catch (err) { next(err); }
  },

  removeMember: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await projectService.removeMember(req.params['projectId'], req.auth!.sub, req.params['userId']);
      sendSuccess(res, null, 'Member removed');
    } catch (err) { next(err); }
  },

  acceptInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await projectService.acceptInvitation(req.body.token, req.auth!.sub);
      sendSuccess(res, result, 'Invitation accepted');
    } catch (err) { next(err); }
  },

  declineInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await projectService.declineInvitation(req.body.token, req.auth!.sub);
      sendSuccess(res, result, 'Invitation declined');
    } catch (err) { next(err); }
  },

  acceptInvitationById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await projectService.acceptInvitationById(req.params['invitationId'], req.auth!.sub);
      sendSuccess(res, result, 'Invitation accepted');
    } catch (err) { next(err); }
  },

  declineInvitationById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await projectService.declineInvitationById(req.params['invitationId'], req.auth!.sub);
      sendSuccess(res, result, 'Invitation declined');
    } catch (err) { next(err); }
  },
};
