import { ProjectRole } from '../interfaces/project.interface';
import { ITask } from '../interfaces/task.interface';

/**
 * Who can do what in a project: the same table as the API's (backend/src/config/permissions.ts), so the SPA
 * offers only what the API allows. The API decides; this only hides what it would refuse.
 */
export const PERMISSIONS = {
  /** See the project and its tasks; create tasks, comments and labels; leave the project. */
  'project.read':      'MEMBER',
  /** Edit or delete any task (a MEMBER: only those they created or are assigned to). */
  'task.editAny':      'ADMIN',
  /** Delete someone else's comment; everyone edits and deletes their own. */
  'comment.deleteAny': 'ADMIN',
  /** Rename, recolor or delete a label. */
  'label.manage':      'ADMIN',
  'project.update':    'ADMIN',
  /** Invite people, manage invitations and remove members: below one's own role. */
  'member.manage':     'ADMIN',
  'member.changeRole': 'OWNER',
  'project.transfer':  'OWNER',
  'project.delete':    'OWNER',
} as const satisfies Record<string, ProjectRole>;

export type ProjectAction = keyof typeof PERMISSIONS;

const ORDER: ProjectRole[] = ['MEMBER', 'ADMIN', 'OWNER'];
const rank = (role: ProjectRole): number => ORDER.indexOf(role);

export const can = (role: ProjectRole | null | undefined, action: ProjectAction): boolean =>
  !!role && rank(role) >= rank(PERMISSIONS[action]);

/** Acting on another member, or on an invitation for a role: only on a role below one's own. */
export const outranks = (actor: ProjectRole | null | undefined, target: ProjectRole): boolean =>
  !!actor && rank(actor) > rank(target);

/** Editing, moving or deleting a task: any of them for an ADMIN, only one's own for a MEMBER (created or assigned). */
export const canEditTask = (
  role: ProjectRole | null | undefined,
  userId: string | null | undefined,
  task: Pick<ITask, 'creatorId' | 'assignees'>,
): boolean =>
  can(role, 'task.editAny')
  || (!!userId && (task.creatorId === userId || (task.assignees?.some((a) => a.userId === userId) ?? false)));

export const ROLE_LABELS: Record<ProjectRole, string> = { OWNER: 'Dueño', ADMIN: 'Administrador', MEMBER: 'Miembro' };
