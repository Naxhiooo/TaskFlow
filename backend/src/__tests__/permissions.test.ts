import { Role } from '@prisma/client';
import { PERMISSIONS, ProjectAction, can, outranks } from '../config/permissions';

const { OWNER, ADMIN, MEMBER } = Role;

describe('the permission table of a project', () => {
  // Who may do each action: one row per action, as agreed for F83.
  const expected: Record<ProjectAction, Role[]> = {
    'project.read':      [OWNER, ADMIN, MEMBER],
    'task.editAny':      [OWNER, ADMIN],
    'comment.deleteAny': [OWNER, ADMIN],
    'label.manage':      [OWNER, ADMIN],
    'project.update':    [OWNER, ADMIN],
    'member.manage':     [OWNER, ADMIN],
    'member.changeRole': [OWNER],
    'project.transfer':  [OWNER],
    'project.delete':    [OWNER],
  };

  it.each(Object.keys(PERMISSIONS) as ProjectAction[])('%s', (action) => {
    expect([OWNER, ADMIN, MEMBER].filter((role) => can(role, action))).toEqual(expected[action]);
  });

  it('lets nobody without a role do anything', () => {
    expect(can(undefined, 'project.read')).toBe(false);
    expect(can(null, 'project.read')).toBe(false);
  });

  it('lets someone act on another member only below their own role', () => {
    expect(outranks(OWNER, ADMIN)).toBe(true);
    expect(outranks(ADMIN, MEMBER)).toBe(true);
    expect(outranks(ADMIN, ADMIN)).toBe(false);
    expect(outranks(MEMBER, MEMBER)).toBe(false);
    expect(outranks(ADMIN, OWNER)).toBe(false);
    expect(outranks(undefined, MEMBER)).toBe(false);
  });
});
