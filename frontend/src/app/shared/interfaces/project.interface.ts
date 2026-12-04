import { IUser } from './user.interface';

export type ProjectRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface IProjectMember {
  id: string;
  projectId: string;
  userId: string;
  role: ProjectRole;
  joinedAt: string;
  user?: IUser;
}

export interface IProjectInvitation {
  id:        string;
  email:     string;
  role:      ProjectRole;
  status:    'PENDING' | 'ACCEPTED' | 'DECLINED';
  expiresAt: string;
  createdAt: string;
}

export interface IProject {
  id: string;
  name: string;
  description: string | null;
  slug: string;
  createdAt: string;
  updatedAt: string;
  members?:     IProjectMember[];
  invitations?: IProjectInvitation[];
  _count?:        { tasks: number };
  doneTasksCount?: number;
}

/** A deleted project its owner can still restore, until `purgeAt`. */
export interface IArchivedProject {
  id:          string;
  name:        string;
  description: string | null;
  archivedAt:  string;
  purgeAt:     string;
}

export interface ICreateProjectRequest {
  name: string;
  description?: string;
}

export interface IUpdateProjectRequest {
  name?: string;
  description?: string;
}

export interface IInviteMemberRequest {
  email: string;
  role?: ProjectRole;
}
