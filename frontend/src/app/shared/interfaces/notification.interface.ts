export type NotificationType = 'task.assigned' | 'comment.created' | 'member.joined' | 'project.invited';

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
  createdAt: string;
}
