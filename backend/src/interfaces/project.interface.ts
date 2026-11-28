import { Role } from '@prisma/client';
import { IUserPublic } from './user.interface';

export interface IProject {
  id: string;
  name: string;
  description: string | null;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IProjectMember {
  id: string;
  projectId: string;
  userId: string;
  role: Role;
  joinedAt: Date;
  user?: IUserPublic;
}

export interface IProjectWithMembers extends IProject {
  members: IProjectMember[];
}

export interface ICreateProjectDto {
  name: string;
  description?: string | null;
}

export interface IUpdateProjectDto {
  name?: string;
  description?: string | null;
}

export interface IInviteMemberDto {
  email: string;
  role?: Role;
}

export interface IUpdateMemberRoleDto {
  role: Role;
}
