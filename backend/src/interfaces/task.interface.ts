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
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  /** Calendar day, YYYY-MM-DD. */
  dueDate?: string | null;
  assigneeIds?: string[];
  labelIds?: string[];
}

export interface IUpdateTaskDto {
  title?: string;
  /** null (or blank text) clears it. */
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  /** Calendar day, YYYY-MM-DD; null clears it. */
  dueDate?: string | null;
  assigneeIds?: string[];
  /** Where to put it in its column (after the status change, if any): 0 is the top. The column is numbered again. */
  position?: number;
  /** The task's labels, all of them: they replace the ones it had. */
  labelIds?: string[];
  /** updatedAt of the version the client edited: the update answers 409 if the task changed since. */
  expectedUpdatedAt?: string;
}

/** One change to several tasks at once (the list's selection): at least one of the fields. */
export interface IBulkTaskChange {
  /** They go to the end of that column, in the order of taskIds. */
  status?: TaskStatus;
  priority?: TaskPriority;
  /** A member of the project, added to every task that does not have them yet. */
  assign?: string;
  /** Taken off every task that has them. */
  unassign?: string;
}

export interface IBulkTaskUpdateDto extends IBulkTaskChange {
  taskIds: string[];
}

export interface ITaskFilters {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  search?: string;
}
