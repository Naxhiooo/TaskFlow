import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TaskListComponent, sortTasks } from './task-list.component';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { ITask } from '../../../../shared/interfaces/task.interface';

const task = (id: string, fields: Partial<ITask> = {}) =>
  ({ id, title: id, status: 'TODO', priority: 'MEDIUM', dueDate: null, assignees: [], ...fields }) as ITask;
const person = (name: string) => ({ userId: name, user: { id: name, name, avatarUrl: null } });
const ids = (tasks: ITask[]) => tasks.map((t) => t.id);

describe('sortTasks', () => {
  const tasks = [
    task('b-sin-fecha', { priority: 'LOW' }),
    task('c-diciembre', { dueDate: '2026-12-20T00:00:00.000Z', priority: 'CRITICAL', status: 'IN_REVIEW', assignees: [person('Beto')] }),
    task('a-noviembre', { dueDate: '2026-11-15T00:00:00.000Z', priority: 'HIGH', status: 'DONE', assignees: [person('Ana'), person('Zoe')] }),
  ];

  it('sorts by due date, with the tasks without one last in both directions', () => {
    expect(ids(sortTasks(tasks, { key: 'dueDate', dir: 'asc' }))).toEqual(['a-noviembre', 'c-diciembre', 'b-sin-fecha']);
    expect(ids(sortTasks(tasks, { key: 'dueDate', dir: 'desc' }))).toEqual(['c-diciembre', 'a-noviembre', 'b-sin-fecha']);
  });

  it('sorts by priority, status and first assignee', () => {
    expect(ids(sortTasks(tasks, { key: 'priority', dir: 'desc' }))).toEqual(['c-diciembre', 'a-noviembre', 'b-sin-fecha']);
    expect(ids(sortTasks(tasks, { key: 'status', dir: 'asc' }))).toEqual(['b-sin-fecha', 'c-diciembre', 'a-noviembre']);
    expect(ids(sortTasks(tasks, { key: 'assignee', dir: 'asc' }))).toEqual(['a-noviembre', 'c-diciembre', 'b-sin-fecha']);
  });

  it('breaks ties by title, and leaves the list it was given as it was', () => {
    const tied = [task('zeta'), task('alfa'), task('Ñandú')];

    expect(ids(sortTasks(tied, { key: 'priority', dir: 'asc' }))).toEqual(['alfa', 'Ñandú', 'zeta']);
    expect(ids(tied)).toEqual(['zeta', 'alfa', 'Ñandú']);
  });
});

describe('TaskListComponent', () => {
  const tasks = signal<ITask[]>([]);
  let list: TaskListComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TaskListComponent],
      providers: [
        { provide: TaskService, useValue: { tasks, loading: () => false, loadError: () => false } },
        { provide: ProjectService, useValue: { selected: () => null } },
      ],
    });
    TestBed.overrideComponent(TaskListComponent, { set: { template: '', imports: [] } });
    list = TestBed.createComponent(TaskListComponent).componentInstance;
  });

  it('shows the soonest due first, and turns the order around on a second click', () => {
    tasks.set([task('later', { dueDate: '2026-12-20T00:00:00.000Z' }), task('sooner', { dueDate: '2026-12-02T00:00:00.000Z' })]);

    expect(ids(list.rows())).toEqual(['sooner', 'later']);
    list.sortBy('dueDate');
    expect(ids(list.rows())).toEqual(['later', 'sooner']);
    expect(list.ariaSort('dueDate')).toBe('descending');
    expect(list.ariaSort('status')).toBe('none');
  });

  it('starts priority with the most urgent', () => {
    tasks.set([task('low', { priority: 'LOW' }), task('critical', { priority: 'CRITICAL' })]);

    list.sortBy('priority');

    expect(ids(list.rows())).toEqual(['critical', 'low']);
  });

  it('shows only the tasks that pass the filters', () => {
    tasks.set([task('alta', { priority: 'HIGH' }), task('baja', { priority: 'LOW' })]);

    list.filters.set({ priority: 'HIGH' });

    expect(ids(list.rows())).toEqual(['alta']);
  });
});
