import { realtime } from '../services/realtime.service';
import { getIo } from '../config/io.config';
import { taskRepository } from '../repositories/task.repository';
import { ITask } from '../interfaces/task.interface';

jest.mock('../config/io.config');
jest.mock('../repositories/task.repository');
jest.mock('../utils/logger.utils', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() } }));

const emit = jest.fn();
const socketsLeave = jest.fn();
const io = { to: jest.fn(() => ({ emit })), in: jest.fn(() => ({ socketsLeave })) };

const task = (id: string) => ({ id, title: id, projectId: 'proj-1' }) as unknown as ITask;

beforeEach(() => (getIo as jest.Mock).mockReturnValue(io));

describe('realtime: changes to a project\'s tasks', () => {
  it('sends new, changed and deleted tasks to the project\'s room', () => {
    realtime.taskCreated('proj-1', task('t1'));
    realtime.taskUpdated('proj-1', task('t2'));
    realtime.taskDeleted('proj-1', 't3');

    expect(io.to.mock.calls).toEqual([['project:proj-1'], ['project:proj-1'], ['project:proj-1']]);
    expect(emit.mock.calls).toEqual([['task:created', task('t1')], ['task:updated', task('t2')], ['task:deleted', 't3']]);
  });

  it('reads the tasks again after a change made elsewhere and sends them', async () => {
    (taskRepository.findManyByIds as jest.Mock).mockResolvedValue([task('t1'), task('t2')]);

    await realtime.tasksChanged('proj-1', ['t1', 't2']);

    expect(taskRepository.findManyByIds).toHaveBeenCalledWith(['t1', 't2'], 'proj-1');
    expect(emit.mock.calls).toEqual([['task:updated', task('t1')], ['task:updated', task('t2')]]);
  });

  it('reads nothing when no task changed, or when no socket server is running', async () => {
    await realtime.tasksChanged('proj-1', []);
    (getIo as jest.Mock).mockReturnValue(undefined);
    await realtime.tasksChanged('proj-1', ['t1']);

    expect(taskRepository.findManyByIds).not.toHaveBeenCalled();
  });

  it('only logs a failure to read them, since the change itself is saved', async () => {
    (taskRepository.findManyByIds as jest.Mock).mockRejectedValue(new Error('database down'));

    await expect(realtime.tasksChanged('proj-1', ['t1'])).resolves.toBeUndefined();
    expect(emit).not.toHaveBeenCalled();
  });

  it('takes the connections of someone who left the project out of its room', () => {
    realtime.removeFromProject('proj-1', 'user-7');

    expect(io.in).toHaveBeenCalledWith('user:user-7');
    expect(socketsLeave).toHaveBeenCalledWith('project:proj-1');
  });
});
