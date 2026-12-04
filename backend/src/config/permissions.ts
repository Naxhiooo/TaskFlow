import { Role } from '@prisma/client';

/**
 * Who can do what in a project. Roles go MEMBER < ADMIN < OWNER, and each action names the least role that may
 * do it. Two rules sit on top of the table:
 * - Acting on another member or on an invitation takes a role above theirs: an ADMIN removes MEMBERs and
 *   manages MEMBER invitations; only the OWNER does that for ADMINs (outranks).
 * - Anyone but the OWNER can leave the project: the OWNER hands it over first, and stays as ADMIN.
 * The SPA keeps the same table (frontend/src/app/shared/utils/permissions.ts) to offer only what is allowed.
 */
export const PERMISSIONS = {
  /** See the project, its tasks, stats and activity; create tasks, comments and labels; leave the project. */
  'project.read':      Role.MEMBER,
  /** Edit or delete any task. A MEMBER edits and deletes only the tasks they created or are assigned to. */
  'task.editAny':      Role.ADMIN,
  /** Delete someone else's comment. Everyone edits and deletes their own; nobody edits another's. */
  'comment.deleteAny': Role.ADMIN,
  /** Rename, recolor or delete a label, which changes every task that carries it. */
  'label.manage':      Role.ADMIN,
  'project.update':    Role.ADMIN,
  /** Invite people, manage invitations and remove members: only below one's own role. */
  'member.manage':     Role.ADMIN,
  /** Make a MEMBER an ADMIN, or the other way round. */
  'member.changeRole': Role.OWNER,
  'project.transfer':  Role.OWNER,
  'project.delete':    Role.OWNER,
} as const satisfies Record<string, Role>;

export type ProjectAction = keyof typeof PERMISSIONS;

const ORDER: Role[] = [Role.MEMBER, Role.ADMIN, Role.OWNER];

export const rankOf = (role: Role): number => ORDER.indexOf(role);

export const can = (role: Role | null | undefined, action: ProjectAction): boolean =>
  !!role && rankOf(role) >= rankOf(PERMISSIONS[action]);

/** Acting on another member, or on an invitation for a role: only on a role below one's own. */
export const outranks = (actor: Role | null | undefined, target: Role): boolean =>
  !!actor && rankOf(actor) > rankOf(target);
