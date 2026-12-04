export type NotificationType =
  | 'task.assigned' | 'comment.created' | 'comment.mention' | 'member.joined' | 'project.invited'
  | 'member.role_changed' | 'project.transferred' | 'task.due';

export interface INotification {
  id:        string;
  userId:    string;
  type:      NotificationType;
  title:     string;
  body:      string;
  read:      boolean;
  projectId: string | null;
  taskId:    string | null;
  metadata:  Record<string, unknown> | null;
  createdAt: Date;
  /** The project's name, while the user is a member of it (an invitation: the project they were invited to). */
  projectName?: string | null;
}

export interface ICreateNotificationDto {
  userId:    string;
  type:      NotificationType;
  title:     string;
  body:      string;
  projectId?: string;
  taskId?:    string;
  metadata?:  Record<string, unknown>;
}
