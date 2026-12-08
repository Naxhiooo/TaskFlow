import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, Subject, defer, of } from 'rxjs';
import { ProjectDetailComponent } from './project-detail.component';
import { ProjectService } from '../../services/project.service';
import { TaskService } from '../../services/task.service';
import { SocketService } from '../../../../core/services/socket.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ITask } from '../../../../shared/interfaces/task.interface';

const task = (id: string, projectId = 'p1') => ({ id, projectId, title: id, status: 'TODO', position: 0 }) as ITask;

describe('ProjectDetailComponent', () => {
  const tasks = signal<ITask[]>([]);
  const loadError = signal(false);
  const taskService = {
    tasks, loadError,
    loadByProject: vi.fn(),
    refresh: vi.fn(() => of(undefined)),
    addFromSocket: vi.fn(), updateFromSocket: vi.fn(), removeFromSocket: vi.fn(), applyPlaces: vi.fn(),
  };
  const router = { navigate: vi.fn(() => Promise.resolve(true)) };
  const toast = { error: vi.fn() };
  let created: Subject<ITask>;
  let positions: Subject<Array<{ id: string; position: number }>>;
  let connects: Subject<void>;
  let socket: Record<string, unknown>;

  /** The board the API answers with. */
  const board = (list: ITask[]) => taskService.loadByProject.mockImplementation(() => defer(() => { tasks.set(list); return of(undefined); }));

  const create = (inputs: { id: string; task?: string }): ComponentFixture<ProjectDetailComponent> => {
    const fixture = TestBed.createComponent(ProjectDetailComponent);
    fixture.componentRef.setInput('id', inputs.id);
    if (inputs.task) fixture.componentRef.setInput('task', inputs.task);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    tasks.set([]);
    loadError.set(false);
    created = new Subject();
    positions = new Subject();
    connects = new Subject();
    socket = {
      connected: false, joinProject: vi.fn(), leaveProject: vi.fn(),
      onTaskCreated: () => created, onTaskUpdated: () => new Subject(), onTaskDeleted: () => new Subject(),
      onTaskPositions: () => positions, onConnect: () => connects,
    };
    TestBed.configureTestingModule({
      imports: [ProjectDetailComponent],
      providers: [
        { provide: TaskService, useValue: taskService },
        { provide: ProjectService, useValue: { selected: signal(null), selectedError: signal(null), loadById: () => of(undefined) } },
        { provide: SocketService, useValue: socket },
        { provide: ToastService, useValue: toast },
        { provide: AuthService, useValue: { currentUser: () => null } },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: {} },
      ],
    });
    // Only the page's logic: none of its views.
    TestBed.overrideComponent(ProjectDetailComponent, { set: { template: '', imports: [] } });
  });

  it('opens the task named in the address once the board has loaded', () => {
    board([task('t1'), task('t2')]);

    const page = create({ id: 'p1', task: 't2' }).componentInstance;

    expect(page.modalOpen()).toBe(true);
    expect(page.modalTask()?.id).toBe('t2');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says so, and takes it out of the address, when that task is not on the board', () => {
    board([task('t1')]);

    const page = create({ id: 'p1', task: 'gone' }).componentInstance;

    expect(page.modalOpen()).toBe(false);
    expect(toast.error).toHaveBeenCalledWith('Esa tarea ya no existe o no es de este proyecto.');
    expect(router.navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { task: null }, replaceUrl: true }));
  });

  it('reports nothing about the task when the board itself failed to load', () => {
    taskService.loadByProject.mockImplementation(() => defer(() => { loadError.set(true); return EMPTY; }));

    const page = create({ id: 'p1', task: 't2' }).componentInstance;

    expect(page.modalOpen()).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('opens a task linked while the page is open, as from a notification', () => {
    board([task('t1'), task('t2')]);
    const fixture = create({ id: 'p1' });

    fixture.componentRef.setInput('task', 't2');
    fixture.detectChanges();

    expect(fixture.componentInstance.modalTask()?.id).toBe('t2');
  });

  it('names a task opened on the board in the address, and takes it out on closing', () => {
    board([task('t1')]);
    const page = create({ id: 'p1' }).componentInstance;

    page.openTask(task('t1'));
    expect(page.modalTask()?.id).toBe('t1');
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { task: 't1' }, replaceUrl: true }));

    page.closeModal();
    expect(page.modalOpen()).toBe(false);
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { task: null } }));
  });

  it('only adds new tasks of its own project', () => {
    board([]);
    create({ id: 'p1' });

    created.next(task('t9', 'p2'));
    created.next(task('t1', 'p1'));

    expect(taskService.addFromSocket).toHaveBeenCalledTimes(1);
    expect(taskService.addFromSocket).toHaveBeenCalledWith(task('t1', 'p1'));
  });

  it('puts in their new places the cards that a move on any board shifted', () => {
    board([]);
    create({ id: 'p1' });

    positions.next([{ id: 't2', position: 3 }]);

    expect(taskService.applyPlaces).toHaveBeenCalledWith([{ id: 't2', position: 3 }]);
  });

  it('opens the list with the filters of a figure from the stats, and drops them for another project', () => {
    board([]);
    const fixture = create({ id: 'p1' });
    const page = fixture.componentInstance;

    page.showTasks({ due: 'overdue' });
    expect(page.activeTab).toBe('list');
    expect(page.filters()).toEqual({ due: 'overdue' });

    fixture.componentRef.setInput('id', 'p2');
    fixture.detectChanges();
    expect(page.filters()).toEqual({});
  });

  it('reads the board again after reconnecting, but not on the first connection', () => {
    board([]);
    create({ id: 'p1' });

    connects.next();
    expect(taskService.refresh).not.toHaveBeenCalled();

    connects.next();
    expect(taskService.refresh).toHaveBeenCalledWith('p1');
  });
});
