export type NotificationType =
  | 'task.assigned' | 'comment.created' | 'comment.mention' | 'member.joined' | 'project.invited'
  | 'member.role_changed' | 'project.transferred' | 'task.due';

/** The types a user can turn off (the rest always arrive: invitations, changes of role or owner). */
export type ConfigurableNotificationType = 'task.assigned' | 'comment.created' | 'comment.mention' | 'member.joined' | 'task.due';

/** What a user wants to be told, and how. `email` is null for the types that only reach the bell. */
export interface INotificationPreferences {
  types: Array<{ type: ConfigurableNotificationType; inApp: boolean; email: boolean | null }>;
  mutedProjectIds: string[];
}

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
