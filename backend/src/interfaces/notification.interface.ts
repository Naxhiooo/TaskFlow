export type NotificationType = 'task.assigned' | 'comment.created' | 'comment.mention' | 'member.joined' | 'project.invited';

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
