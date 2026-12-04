export type NotificationType =
  | 'task.assigned' | 'comment.created' | 'comment.mention' | 'member.joined' | 'project.invited'
  | 'member.role_changed' | 'project.transferred';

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
  /** The project's name while the user is a member of it (an invitation: the project they are invited to). */
  projectName?: string | null;
}
