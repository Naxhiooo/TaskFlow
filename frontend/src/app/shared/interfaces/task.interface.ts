import { ILabel } from './label.interface';
export type { ILabel };

export type TaskStatus   = 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface ITaskAssignee {
  userId: string;
  user: { id: string; name: string; avatarUrl: string | null };
}

export interface ITask {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  position: number;
  projectId: string;
  creatorId: string;
  createdAt: string;
  updatedAt: string;
  assignees?: ITaskAssignee[];
  creator?: { id: string; name: string; avatarUrl: string | null };
  labels?: { label: ILabel }[];
  _count?: { comments: number };
}

export interface ICreateTaskRequest {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string;
  assigneeIds?: string[];
  labelIds?: string[];
}

export interface IUpdateTaskLabelsRequest {
  addLabelIds?:    string[];
  removeLabelIds?: string[];
}

export interface IUpdateTaskRequest {
  title?: string;
  /** null clears it. */
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  /** Calendar day, YYYY-MM-DD; null clears it. */
  dueDate?: string | null;
  assigneeIds?: string[];
  position?: number;
  /** updatedAt of the version being edited: the API answers 409 if the task changed since. */
  expectedUpdatedAt?: string;
}

export interface ITaskFilters {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  search?: string;
}

export const TASK_STATUS_ORDER: TaskStatus[] = [
  'BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE',
];
