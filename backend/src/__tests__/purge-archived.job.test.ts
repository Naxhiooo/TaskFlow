import { purgeArchived } from '../jobs/purge-archived.job';
import { projectRepository } from '../repositories/project.repository';
import { taskRepository } from '../repositories/task.repository';
import { notificationRepository } from '../repositories/notification.repository';
import { activityRepository } from '../repositories/activity.repository';
import { notificationPreferenceRepository } from '../repositories/notification-preference.repository';

jest.mock('../repositories/project.repository');
jest.mock('../repositories/task.repository');
jest.mock('../repositories/notification.repository');
jest.mock('../repositories/notification-preference.repository');
jest.mock('../repositories/activity.repository', () => ({ activityRepository: { deleteForProject: jest.fn() } }));
jest.mock('../utils/logger.utils', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));

const NOW = new Date('2026-12-31T08:00:00Z');

describe('purgeArchived', () => {
  beforeEach(() => jest.clearAllMocks());

  it('removes for good what was deleted more than 30 days ago, with its notifications and log', async () => {
    (taskRepository.archivedIdsBefore as jest.Mock).mockResolvedValue(['t1', 't2']);
    (projectRepository.archivedIdsBefore as jest.Mock).mockResolvedValue(['p1']);

    expect(await purgeArchived(NOW)).toEqual({ projects: 1, tasks: 2 });

    expect((taskRepository.archivedIdsBefore as jest.Mock).mock.calls[0][0]).toEqual(new Date('2026-12-01T08:00:00Z'));
    expect((projectRepository.archivedIdsBefore as jest.Mock).mock.calls[0][0]).toEqual(new Date('2026-12-01T08:00:00Z'));
    expect(taskRepository.purge).toHaveBeenCalledWith(['t1', 't2']);
    expect(notificationRepository.deleteForTasks).toHaveBeenCalledWith(['t1', 't2']);
    expect(projectRepository.delete).toHaveBeenCalledWith('p1');
    expect(notificationRepository.deleteForProject).toHaveBeenCalledWith('p1');
    expect(notificationPreferenceRepository.deleteForProject).toHaveBeenCalledWith('p1');
    expect(activityRepository.deleteForProject).toHaveBeenCalledWith('p1');
  });

  it('does nothing when nothing is due', async () => {
    (taskRepository.archivedIdsBefore as jest.Mock).mockResolvedValue([]);
    (projectRepository.archivedIdsBefore as jest.Mock).mockResolvedValue([]);

    expect(await purgeArchived(NOW)).toEqual({ projects: 0, tasks: 0 });
    expect(taskRepository.purge).not.toHaveBeenCalled();
    expect(projectRepository.delete).not.toHaveBeenCalled();
  });
});
