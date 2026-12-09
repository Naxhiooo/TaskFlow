import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Dialog } from '@angular/cdk/dialog';
import type { Mock } from 'vitest';
import { EMPTY, Subject, defer, of } from 'rxjs';
import { ProjectDetailComponent } from './project-detail.component';
import { ProjectService } from '../../services/project.service';
import { TaskService } from '../../services/task.service';
import { SocketService } from '../../../../core/services/socket.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../auth/services/auth.service';
import { KeyboardShortcutsService } from '../../services/keyboard-shortcuts.service';
import { ShortcutsDialogComponent } from '../../components/shortcuts-dialog/shortcuts-dialog.component';
import { ITask } from '../../../../shared/interfaces/task.interface';
import { IProject } from '../../../../shared/interfaces/project.interface';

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
  const selected = signal<IProject | null>(null);

  /** The dialogs the page opened, which a test closes as Escape or a click outside would. */
  let opened: Array<{ config: Record<string, unknown>; closed: Subject<unknown>; close: Mock }>;
  const dialog = {
    openDialogs: [] as unknown[],
    open: vi.fn((_content: unknown, config: Record<string, unknown>) => {
      const closed = new Subject<unknown>();
      const ref = { config, closed, close: vi.fn(() => { closed.next(undefined); closed.complete(); }) };
      opened.push(ref);
      return ref;
    }),
  };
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
    selected.set(null);
    opened = [];
    dialog.openDialogs = [];
    localStorage.removeItem('tf_shortcuts');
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
        { provide: ProjectService, useValue: { selected, selectedError: signal(null), loadById: () => of(undefined) } },
        { provide: Dialog, useValue: dialog },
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

  describe('the task dialog', () => {
    it('opens a task in a dialog named by its title, starting on the dialog itself', () => {
      board([task('t1')]);
      const page = create({ id: 'p1' }).componentInstance;

      page.openTask(task('t1'));

      expect(dialog.open).toHaveBeenCalledTimes(1);
      expect(opened[0].config).toEqual(expect.objectContaining({ ariaLabelledBy: 'task-modal-title', autoFocus: 'dialog' }));
    });

    it('starts a new task in its title field, in the column it was asked for', () => {
      board([]);
      const page = create({ id: 'p1' }).componentInstance;

      page.newTask('IN_PROGRESS');

      expect(page.modalTask()).toBeNull();
      expect(page.modalDefaultStatus()).toBe('IN_PROGRESS');
      expect(opened[0].config).toEqual(expect.objectContaining({ autoFocus: '#task-title' }));
    });

    it('takes the task out of the address when the dialog closes on its own (Escape, a click outside)', () => {
      board([task('t1')]);
      const page = create({ id: 'p1' }).componentInstance;
      page.openTask(task('t1'));

      opened[0].close();

      expect(page.modalOpen()).toBe(false);
      expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { task: null } }));
    });

    it('closes the open one, and leaves the address alone, when another task takes its place', () => {
      board([task('t1'), task('t2')]);
      const page = create({ id: 'p1' }).componentInstance;
      page.openTask(task('t1'));
      router.navigate.mockClear();

      page.openTask(task('t2'));

      expect(opened[0].close).toHaveBeenCalled();
      expect(page.modalTask()?.id).toBe('t2');
      expect(router.navigate).toHaveBeenCalledTimes(1);
      expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { task: 't2' } }));
    });

    it('closes it when the page goes away', () => {
      board([task('t1')]);
      const fixture = create({ id: 'p1' });
      fixture.componentInstance.openTask(task('t1'));

      fixture.destroy();

      expect(opened[0].close).toHaveBeenCalled();
    });
  });

  describe('the keyboard shortcuts', () => {
    let page: ProjectDetailComponent;
    const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      return event;
    };

    beforeEach(() => {
      board([]);
      page = create({ id: 'p1' }).componentInstance;
      selected.set({ id: 'p1', members: [] } as unknown as IProject);
    });

    it('opens a new task with N', () => {
      const event = press('n');

      expect(opened).toHaveLength(1);
      expect(page.modalTask()).toBeNull();
      expect(page.modalDefaultStatus()).toBe('TODO');
      expect(event.defaultPrevented).toBe(true);
    });

    it('goes to the search with /, without typing it there', () => {
      const search = document.createElement('input');
      search.id = 'task-search';
      document.body.appendChild(search);

      const event = press('/');

      expect(document.activeElement).toBe(search);
      expect(event.defaultPrevented).toBe(true);
      search.remove();
    });

    it('lists the shortcuts with ?, on any tab', () => {
      page.activeTab = 'members';

      press('?', { shiftKey: true });

      expect(dialog.open).toHaveBeenCalledWith(ShortcutsDialogComponent, expect.objectContaining({ ariaLabelledBy: 'shortcuts-dialog-title' }));
    });

    it('keeps N and / to the tabs that show tasks', () => {
      page.activeTab = 'stats';

      press('n');
      press('/');

      expect(dialog.open).not.toHaveBeenCalled();
    });

    it('does nothing while typing in a field, with a modifier held, or with a dialog open', () => {
      const field = document.createElement('textarea');
      document.body.appendChild(field);

      press('n', {}, field);
      press('n', { ctrlKey: true });
      press('n', { metaKey: true });
      dialog.openDialogs = [{}];
      press('n');

      expect(dialog.open).not.toHaveBeenCalled();
      field.remove();
    });

    it('does nothing once turned off, which this browser then remembers', () => {
      TestBed.inject(KeyboardShortcutsService).setEnabled(false);

      press('n');
      press('?');

      expect(dialog.open).not.toHaveBeenCalled();
      expect(new KeyboardShortcutsService().enabled()).toBe(false);
    });
  });
});
