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
  /** All the task's labels: the list replaces the ones it has. */
  labelIds?: string[];
  /** Where a moved card goes: its index in the column of its status, counted without it. */
  position?: number;
  /** updatedAt of the version being edited: the API answers 409 if the task changed since. */
  expectedUpdatedAt?: string;
}

/** By due day, on the user's calendar: past it and not done, due from today through 7 days, or without a date. */
export type DueFilter = 'overdue' | 'soon' | 'none';

export interface ITaskFilters {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  search?: string;
  due?: DueFilter;
}

/** A task of "Mis tareas", which spans projects: it comes with its project's name. */
export interface IMyTask extends Pick<ITask, 'id' | 'title' | 'status' | 'priority' | 'dueDate' | 'projectId' | 'updatedAt'> {
  project: { id: string; name: string };
}

/** One change to several tasks at once (the list's selection): at least one of the fields. */
export interface IBulkTaskChange {
  /** They go to the end of that column, in the order sent. */
  status?: TaskStatus;
  priority?: TaskPriority;
  /** A member of the project, added to every task that does not have them. */
  assign?: string;
  /** Taken off every task that has them. */
  unassign?: string;
}

export const TASK_STATUS_ORDER: TaskStatus[] = [
  'BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE',
];
