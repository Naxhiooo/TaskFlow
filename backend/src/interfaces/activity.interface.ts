export type ActivityAction =
  | 'task.created'
  | 'task.updated'
  | 'task.deleted'
  | 'task.status_changed'
  | 'task.assigned'
  | 'comment.created'
  | 'member.invited'
  | 'member.joined'
  | 'member.removed'
  | 'task.restored'
  | 'project.archived'
  | 'project.restored'
  | 'member.left'
  | 'member.role_changed'
  | 'project.transferred'
  | 'project.created'
  | 'project.updated';

export interface IActivity {
  id: string;
  action: ActivityAction;
  projectId: string;
  userId: string;
  entityId: string;
  entityType: 'task' | 'comment' | 'member' | 'project';
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface ICreateActivityDto {
  action: ActivityAction;
  projectId: string;
  userId: string;
  entityId: string;
  entityType: IActivity['entityType'];
  metadata?: Record<string, unknown>;
}
