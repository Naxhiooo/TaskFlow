import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { of, throwError } from 'rxjs';
import { MAX_BULK, TaskListComponent, sortTasks } from './task-list.component';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { KanbanFiltersComponent } from '../kanban-filters/kanban-filters.component';
import { ITask } from '../../../../shared/interfaces/task.interface';
import { ProjectRole } from '../../../../shared/interfaces/project.interface';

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

// ── The list, with the page's services as it uses them ─────────────────
const tasks = signal<ITask[]>([]);
/** The user's role in the project; the user is 'me'. */
const role = signal<ProjectRole>('OWNER');
const taskService = {
  tasks, loading: () => false, loadError: () => false,
  bulkUpdate: vi.fn(), bulkDelete: vi.fn(), bulkRestore: vi.fn(), refresh: vi.fn(),
};
const projectService = {
  selected: () => ({ members: [{ userId: 'me', role: role(), user: { name: 'Yo' } }, { userId: 'ana', role: 'MEMBER', user: { name: 'Ana' } }] }),
};
const confirm = { confirm: vi.fn() };
const announcer = { announce: vi.fn() };

/** With the real table, or with none (to test what the component does). */
const setup = (withTable = false): ComponentFixture<TaskListComponent> => {
  TestBed.configureTestingModule({
    imports: [TaskListComponent],
    providers: [
      { provide: TaskService, useValue: taskService },
      { provide: ProjectService, useValue: projectService },
      { provide: AuthService, useValue: { currentUser: signal({ id: 'me' }) } },
      { provide: ConfirmDialogService, useValue: confirm },
      { provide: LiveAnnouncer, useValue: announcer },
    ],
  });
  TestBed.overrideComponent(TaskListComponent, withTable
    // The filters are a component of their own: not part of this.
    ? { remove: { imports: [KanbanFiltersComponent] }, add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] } }
    : { set: { template: '', imports: [] } });
  const fixture = TestBed.createComponent(TaskListComponent);
  fixture.componentInstance.projectId = 'p1';
  return fixture;
};

beforeEach(() => {
  vi.clearAllMocks();
  role.set('OWNER');
  tasks.set([]);
});

describe('TaskListComponent', () => {
  let fixture: ComponentFixture<TaskListComponent>;
  let list: TaskListComponent;
  let toast: ToastService;
  const messages = () => toast.toasts().map((t) => [t.type, t.message]);

  beforeEach(() => {
    fixture = setup();
    fixture.detectChanges();
    list = fixture.componentInstance;
    toast = TestBed.inject(ToastService);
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

  it('lets a MEMBER choose only the tasks they created or are assigned to; "all" chooses just those', () => {
    role.set('MEMBER');
    tasks.set([task('mia', { creatorId: 'me' }), task('ajena', { creatorId: 'ana' }), task('asignada', { creatorId: 'ana', assignees: [person('me')] })]);

    list.toggleAll(true);

    expect(ids(list.chosen())).toEqual(['asignada', 'mia']);
    expect(list.allChosen()).toBe(true);
    expect(list.canChoose(tasks()[1])).toBe(false);
  });

  it('starts the choice again when the filters change', () => {
    tasks.set([task('a'), task('b')]);
    list.toggleAll(true);
    expect(list.chosen()).toHaveLength(2);

    // Both tasks still pass, but what was chosen is forgotten.
    list.filters.set({ priority: 'MEDIUM' });
    fixture.detectChanges();

    expect(list.chosen()).toEqual([]);
  });

  it('changes the chosen tasks with one request, in the order of the list, and says so', () => {
    tasks.set([task('b'), task('a'), task('c')]);
    taskService.bulkUpdate.mockReturnValue(of([]));
    list.toggle(tasks()[0], true);
    list.toggle(tasks()[1], true);

    list.setStatus('DONE');

    expect(taskService.bulkUpdate).toHaveBeenCalledWith('p1', ['a', 'b'], { status: 'DONE' });
    expect(announcer.announce).toHaveBeenCalledWith('2 tareas en «Completado».');
    expect(messages()).toContainEqual(['success', '2 tareas en «Completado».']);
    expect(list.busy()).toBe(false);
    // They stay chosen, for another change.
    expect(ids(list.chosen())).toEqual(['a', 'b']);
  });

  it('assigns someone, and offers to take off only the people assigned to the chosen tasks', () => {
    tasks.set([task('a', { assignees: [person('Beto')] }), task('b', { assignees: [person('Ana'), person('Beto')] }), task('c', { assignees: [person('Zoe')] })]);
    taskService.bulkUpdate.mockReturnValue(of([]));
    list.toggle(tasks()[0], true);
    list.toggle(tasks()[1], true);

    expect(list.chosenAssignees().map((p) => p.name)).toEqual(['Ana', 'Beto']);

    list.assign('ana', 'Ana');
    expect(taskService.bulkUpdate).toHaveBeenLastCalledWith('p1', ['a', 'b'], { assign: 'ana' });
    expect(announcer.announce).toHaveBeenLastCalledWith('Se asignó a Ana en 2 tareas.');

    list.unassign('Beto', 'Beto');
    expect(taskService.bulkUpdate).toHaveBeenLastCalledWith('p1', ['a', 'b'], { unassign: 'Beto' });
    expect(announcer.announce).toHaveBeenLastCalledWith('Se quitó a Beto de 2 tareas.');
  });

  it('deletes the chosen tasks after a last yes, and "Deshacer" brings them all back', async () => {
    tasks.set([task('a'), task('b')]);
    confirm.confirm.mockResolvedValue(true);
    taskService.bulkDelete.mockReturnValue(of(null));
    taskService.bulkRestore.mockReturnValue(of([]));
    list.toggleAll(true);

    await list.deleteChosen();

    expect(confirm.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Eliminar 2 tareas', confirmLabel: 'Eliminar 2 tareas' }));
    expect(taskService.bulkDelete).toHaveBeenCalledWith('p1', ['a', 'b']);
    expect(list.chosen()).toEqual([]);
    const undo = toast.toasts().find((t) => t.message === '2 tareas eliminadas.');
    expect(undo?.action?.label).toBe('Deshacer');

    toast.runAction(undo!);

    expect(taskService.bulkRestore).toHaveBeenCalledWith('p1', ['a', 'b']);
    expect(announcer.announce).toHaveBeenLastCalledWith('2 tareas restauradas.');
  });

  it('deletes nothing, and keeps the choice, when the last yes does not come', async () => {
    tasks.set([task('a')]);
    confirm.confirm.mockResolvedValue(false);
    list.toggleAll(true);

    await list.deleteChosen();

    expect(confirm.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Eliminar tarea' }));
    expect(taskService.bulkDelete).not.toHaveBeenCalled();
    expect(ids(list.chosen())).toEqual(['a']);
  });

  it('shows the API\'s reason, and reads the list again, when one of the chosen tasks is gone', () => {
    const reason = 'Alguna de las tareas elegidas ya no está en el proyecto. Recarga la lista y vuelve a intentarlo.';
    tasks.set([task('a')]);
    taskService.bulkUpdate.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404, error: { message: reason } })));
    taskService.refresh.mockReturnValue(of(null));
    list.toggleAll(true);

    list.setPriority('HIGH');

    expect(messages()).toContainEqual(['error', reason]);
    expect(announcer.announce).toHaveBeenCalledWith(reason);
    expect(taskService.refresh).toHaveBeenCalledWith('p1');
    expect(list.busy()).toBe(false);
  });

  it('refuses more tasks than the API changes at once, before asking it', () => {
    tasks.set(Array.from({ length: MAX_BULK + 1 }, (_, i) => task(`t${i}`)));
    list.toggleAll(true);

    list.setPriority('LOW');

    expect(taskService.bulkUpdate).not.toHaveBeenCalled();
    expect(messages()).toContainEqual(['error', `Puedes cambiar hasta ${MAX_BULK} tareas a la vez: elige menos.`]);
  });
});

describe('TaskListComponent: choosing in the table', () => {
  it('has a box per row, off for the tasks the user may not change, one for all, and the bar once one is chosen', () => {
    role.set('MEMBER');
    tasks.set([task('mia', { creatorId: 'me' }), task('ajena', { creatorId: 'ana' })]);
    const fixture = setup(true);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    const boxes = [...page.querySelectorAll<HTMLInputElement>('tbody input[type=checkbox]')];

    expect(boxes.map((box) => [box.getAttribute('aria-label'), box.disabled])).toEqual([['Elegir «ajena»', true], ['Elegir «mia»', false]]);
    expect(page.querySelector('#task-list-all')?.getAttribute('aria-label')).toBe('Elegir todas las tareas de la lista');
    expect(page.querySelector('.task-bulk-bar')).toBeNull();

    boxes[1].click();
    fixture.detectChanges();

    // The only one the user may change is chosen: that is all of them.
    expect(page.querySelector<HTMLInputElement>('#task-list-all')?.checked).toBe(true);
    const bar = page.querySelector('.task-bulk-bar');
    expect(bar?.getAttribute('role')).toBe('group');
    expect(bar?.getAttribute('aria-label')).toBe('Acciones para las tareas elegidas');
    expect(bar?.textContent).toContain('1 tarea elegida');
    expect(page.querySelector('tbody tr.task-list-row--chosen')?.textContent).toContain('mia');
  });

  it('marks "all" as partly chosen while only some are', () => {
    tasks.set([task('a'), task('b')]);
    const fixture = setup(true);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('tbody input[type=checkbox]').click();
    fixture.detectChanges();

    const all = fixture.nativeElement.querySelector('#task-list-all') as HTMLInputElement;
    expect(all.indeterminate).toBe(true);
    expect(all.checked).toBe(false);
  });
});
