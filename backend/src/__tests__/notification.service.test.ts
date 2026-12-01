import { notificationService } from '../services/notification.service';
import { notificationRepository } from '../repositories/notification.repository';
import { projectRepository } from '../repositories/project.repository';
import { getIo } from '../config/io.config';

jest.mock('../repositories/notification.repository');
jest.mock('../repositories/project.repository');
jest.mock('../config/io.config');

const stored = (id: string, fields: Record<string, unknown> = {}) => ({
  id, userId: 'user-1', type: 'task.assigned', title: 't', body: 'b', read: false,
  projectId: null, taskId: null, metadata: null, createdAt: new Date('2026-12-01T10:00:00Z'), ...fields,
});

describe('notificationService: the project of each notification', () => {
  beforeEach(() => {
    (projectRepository.findNamesForMember as jest.Mock).mockResolvedValue([{ id: 'proj-1', name: 'Web' }]);
  });

  it('names the projects the user is still a member of, and only those', async () => {
    (notificationRepository.findByUser as jest.Mock).mockResolvedValue([
      stored('n1', { projectId: 'proj-1', taskId: 'task-1' }),
      stored('n2', { projectId: 'proj-gone' }),
      stored('n3', { projectId: 'proj-1' }),
      stored('n4'),
    ]);
    (notificationRepository.countByUser as jest.Mock).mockResolvedValue(4);

    const page = await notificationService.getForUser('user-1', 15, 0);

    expect(projectRepository.findNamesForMember).toHaveBeenCalledWith('user-1', ['proj-1', 'proj-gone']);
    expect(page.items.map((n) => [n.id, n.projectName])).toEqual([
      ['n1', 'Web'], ['n2', null], ['n3', 'Web'], ['n4', null],
    ]);
    expect(page.hasMore).toBe(false);
  });

  it('names the project of an invitation, which the user is not a member of yet', async () => {
    (projectRepository.findNamesForMember as jest.Mock).mockResolvedValue([]);
    (notificationRepository.findByUser as jest.Mock).mockResolvedValue([
      stored('n1', { type: 'project.invited', projectId: 'proj-2', metadata: { invitationId: 'inv-1', projectName: 'Móvil' } }),
      // Only an invitation carries its own name.
      stored('n2', { type: 'member.joined', projectId: 'proj-2', metadata: { projectName: 'Móvil' } }),
    ]);
    (notificationRepository.countByUser as jest.Mock).mockResolvedValue(2);

    const page = await notificationService.getForUser('user-1', 15, 0);

    expect(page.items.map((n) => n.projectName)).toEqual(['Móvil', null]);
  });

  it('sends a new notification, with its project\'s name, to the user\'s room', async () => {
    const emit = jest.fn();
    const to = jest.fn(() => ({ emit }));
    (getIo as jest.Mock).mockReturnValue({ to });
    (notificationRepository.create as jest.Mock).mockResolvedValue(stored('n1', { projectId: 'proj-1', taskId: 'task-1' }));

    const sent = await notificationService.send({
      userId: 'user-1', type: 'task.assigned', title: 't', body: 'b', projectId: 'proj-1', taskId: 'task-1',
    });

    expect(to).toHaveBeenCalledWith('user:user-1');
    expect(emit).toHaveBeenCalledWith('notification', expect.objectContaining({ id: 'n1', projectName: 'Web', taskId: 'task-1' }));
    expect(sent.projectName).toBe('Web');
  });
});
