import { notificationPreferenceService, allows, IPreferences } from '../services/notification-preference.service';
import { notificationPreferenceRepository } from '../repositories/notification-preference.repository';
import { projectRepository } from '../repositories/project.repository';

jest.mock('../repositories/notification-preference.repository', () => ({
  ...jest.requireActual('../repositories/notification-preference.repository'),
  notificationPreferenceRepository: { findForUser: jest.fn(), set: jest.fn(), unmuteAllBut: jest.fn() },
}));
jest.mock('../repositories/project.repository');

const prefs = (general: Record<string, { inApp: boolean; email: boolean }> = {}, muted: string[] = []): IPreferences =>
  ({ general: new Map(Object.entries(general)), muted: new Set(muted) });

describe('allows', () => {
  it('lets everything through by default, and email only for the due-date reminders', () => {
    expect(allows(prefs(), 'task.assigned', 'p1', 'inApp')).toBe(true);
    expect(allows(prefs(), 'task.due', 'p1', 'email')).toBe(true);
    expect(allows(prefs(), 'task.assigned', 'p1', 'email')).toBe(false);
  });

  it('follows the general setting of each type, and silences a muted project entirely', () => {
    const p = prefs({ 'task.due': { inApp: false, email: true } }, ['p-muted']);

    expect(allows(p, 'task.due', 'p1', 'inApp')).toBe(false);
    expect(allows(p, 'task.due', 'p1', 'email')).toBe(true);
    expect(allows(p, 'task.due', 'p-muted', 'email')).toBe(false);
    expect(allows(p, 'comment.mention', 'p-muted', 'inApp')).toBe(false);
  });

  it('never silences invitations nor changes of role or owner in the bell', () => {
    const p = prefs({}, ['p1']);

    expect(allows(p, 'project.invited', 'p1', 'inApp')).toBe(true);
    expect(allows(p, 'project.transferred', 'p1', 'inApp')).toBe(true);
  });
});

describe('notificationPreferenceService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows every type, on unless turned off, and the muted projects', async () => {
    (notificationPreferenceRepository.findForUser as jest.Mock).mockResolvedValue([
      { projectId: '', type: 'task.due', inApp: true, email: false },
      { projectId: 'p2', type: '*', inApp: false, email: false },
    ]);

    const view = await notificationPreferenceService.get('user-1');

    expect(view.types).toEqual([
      { type: 'task.assigned',   inApp: true, email: null },
      { type: 'comment.created', inApp: true, email: null },
      { type: 'comment.mention', inApp: true, email: null },
      { type: 'member.joined',   inApp: true, email: null },
      { type: 'task.due',        inApp: true, email: false },
    ]);
    expect(view.mutedProjectIds).toEqual(['p2']);
  });

  it('saves each type, and mutes only the user\'s own projects (unmuting the rest)', async () => {
    (notificationPreferenceRepository.findForUser as jest.Mock).mockResolvedValue([]);
    (projectRepository.projectIdsOfMember as jest.Mock).mockResolvedValue(['p1']);

    await notificationPreferenceService.update('user-1', {
      types: [{ type: 'task.due', inApp: false, email: true }, { type: 'comment.created', inApp: false, email: false }],
      mutedProjectIds: ['p1', 'someone-elses', 'p1'],
    });

    expect((notificationPreferenceRepository.set as jest.Mock).mock.calls).toEqual([
      ['user-1', '', 'task.due', false, true],
      // Email is not offered for this type: it is left on (it means nothing).
      ['user-1', '', 'comment.created', false, true],
      ['user-1', 'p1', '*', false, false],
    ]);
    expect(projectRepository.projectIdsOfMember).toHaveBeenCalledWith('user-1', ['p1', 'someone-elses']);
    expect(notificationPreferenceRepository.unmuteAllBut).toHaveBeenCalledWith('user-1', ['p1']);
  });

  it('leaves the muted projects alone when the request does not mention them', async () => {
    (notificationPreferenceRepository.findForUser as jest.Mock).mockResolvedValue([]);

    await notificationPreferenceService.update('user-1', { types: [{ type: 'task.assigned', inApp: false }] });

    expect(notificationPreferenceRepository.unmuteAllBut).not.toHaveBeenCalled();
  });
});
