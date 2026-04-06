import { TaskPriority, TaskStatus } from '@prisma/client';
import { IUserPublic } from './user.interface';

export interface ITask {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date | null;
  position: number;
  projectId: string;
  creatorId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ITaskWithRelations extends ITask {
  assignees?: Array<{ userId: string; user: IUserPublic }>;
  creator: IUserPublic;
  labels?: ILabel[];
  _count?: { comments: number };
}

export interface ILabel {
  id: string;
  name: string;
  color: string;
}

export interface ICreateTaskDto {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string;
  assigneeIds?: string[];
  labelIds?: string[];
}

export interface IUpdateTaskDto {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  assigneeIds?: string[];
  position?: number;
  labelIds?: string[];
}

export interface ITaskFilters {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  search?: string;
}
