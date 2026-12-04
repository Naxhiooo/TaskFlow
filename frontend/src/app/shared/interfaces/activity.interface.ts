export type ActivityAction =
  | 'task.created' | 'task.updated' | 'task.deleted'
  | 'task.status_changed' | 'task.assigned'
  | 'comment.created'
  | 'member.invited' | 'member.joined' | 'member.removed'
  | 'member.left' | 'member.role_changed' | 'project.transferred'
  | 'task.restored' | 'project.archived' | 'project.restored'
  | 'project.created' | 'project.updated';

export interface IActivity {
  _id:        string;
  action:     ActivityAction;
  projectId:  string;
  userId:     string;
  entityId:   string;
  entityType: 'task' | 'comment' | 'member' | 'project';
  /** Entries logged before metadata was always stored may lack it. */
  metadata?:  Record<string, unknown>;
  createdAt:  string;
  user:       { name: string; avatarUrl: string | null } | null;
}

export interface IActivityPage {
  items: IActivity[];
  total: number;
  page:  number;
  pages: number;
  limit: number;
}
