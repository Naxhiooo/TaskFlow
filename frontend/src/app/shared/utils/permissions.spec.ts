import { PERMISSIONS, ProjectAction, can, outranks } from './permissions';
import { ProjectRole } from '../interfaces/project.interface';

describe('the permission table (same as the API\'s)', () => {
  const expected: Record<ProjectAction, ProjectRole[]> = {
    'project.read':      ['OWNER', 'ADMIN', 'MEMBER'],
    'task.editAny':      ['OWNER', 'ADMIN'],
    'comment.deleteAny': ['OWNER', 'ADMIN'],
    'label.manage':      ['OWNER', 'ADMIN'],
    'project.update':    ['OWNER', 'ADMIN'],
    'member.manage':     ['OWNER', 'ADMIN'],
    'member.changeRole': ['OWNER'],
    'project.transfer':  ['OWNER'],
    'project.delete':    ['OWNER'],
  };

  it.each(Object.keys(PERMISSIONS) as ProjectAction[])('%s', (action) => {
    expect((['OWNER', 'ADMIN', 'MEMBER'] as ProjectRole[]).filter((role) => can(role, action))).toEqual(expected[action]);
  });

  it('lets someone act on another member only below their own role', () => {
    expect(outranks('OWNER', 'ADMIN')).toBe(true);
    expect(outranks('ADMIN', 'MEMBER')).toBe(true);
    expect(outranks('ADMIN', 'ADMIN')).toBe(false);
    expect(outranks(null, 'MEMBER')).toBe(false);
  });
});
