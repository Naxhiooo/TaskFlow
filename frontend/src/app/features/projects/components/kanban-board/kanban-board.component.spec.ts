import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { of, throwError } from 'rxjs';
import { KanbanBoardComponent } from './kanban-board.component';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ITask, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { IProject, ProjectRole } from '../../../../shared/interfaces/project.interface';

const card = (id: string, status: TaskStatus, position: number, extra: Partial<ITask> = {}) =>
  ({ id, title: id, status, position, createdAt: '2026-12-01T10:00:00.000Z', creatorId: 'someone', ...extra }) as ITask;

describe('KanbanBoardComponent', () => {
  const tasks = signal<ITask[]>([]);
  const taskService = { tasks, applyPlaces: vi.fn(), removeFromSocket: vi.fn(), update: vi.fn() };
  const selected = signal<IProject | null>(null);
  const currentUser = signal<{ id: string } | null>(null);
  const toast = { error: vi.fn() };
  const announcer = { announce: vi.fn(async () => undefined) };
  const moved = card('t1', 'TODO', 0);
  let board: KanbanBoardComponent;

  /** The card dropped at `currentIndex` of a column that shows `shown`: another column, or its own. */
  const drop = (shown: ITask[], currentIndex: number, sameColumn = false, previousIndex = 0) => {
    const container = { data: shown };
    return {
      item: { data: moved }, container, previousContainer: sameColumn ? container : { data: [] },
      previousIndex, currentIndex,
    } as unknown as CdkDragDrop<ITask[]>;
  };
  const failWith = (status: number) => taskService.update.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
  const signIn = (id: string, role: ProjectRole) => {
    currentUser.set({ id });
    selected.set({ members: [{ userId: id, role }] } as unknown as IProject);
  };
  /** The places the board showed last, as "id:status:position". */
  const lastPlaces = () =>
    (taskService.applyPlaces.mock.lastCall![0] as ITask[]).map((t) => `${t.id}:${t.status}:${t.position}`);

  beforeEach(() => {
    vi.clearAllMocks();
    tasks.set([moved, card('a', 'DONE', 0), card('b', 'DONE', 1), card('c', 'DONE', 2)]);
    selected.set(null);
    currentUser.set(null);
    TestBed.configureTestingModule({
      imports: [KanbanBoardComponent],
      providers: [
        { provide: TaskService, useValue: taskService },
        { provide: ProjectService, useValue: { selected } },
        { provide: AuthService, useValue: { currentUser } },
        { provide: ToastService, useValue: toast },
        { provide: LiveAnnouncer, useValue: announcer },
      ],
    });
    // Only the board's logic: no template, so none of its children.
    TestBed.overrideComponent(KanbanBoardComponent, { set: { template: '', imports: [] } });
    board = TestBed.createComponent(KanbanBoardComponent).componentInstance;
    board.projectId = 'p1';
  });

  describe('dropping a card', () => {
    const done = () => tasks().filter((t) => t.status === 'DONE');

    it('shows the move at once, its column numbered as the API numbers it, and saves it', () => {
      taskService.update.mockReturnValue(of({}));

      board.onDrop(drop(done(), 2), 'DONE');

      expect(lastPlaces()).toEqual(['a:DONE:0', 'b:DONE:1', 't1:DONE:2', 'c:DONE:3']);
      expect(taskService.update).toHaveBeenCalledWith('p1', 't1', { status: 'DONE', position: 2 });
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('sends its place in the whole column when the filters show only part of it', () => {
      taskService.update.mockReturnValue(of({}));
      const [a, , c] = done();   // b is filtered out

      board.onDrop(drop([a, c], 1), 'DONE');
      expect(taskService.update).toHaveBeenLastCalledWith('p1', 't1', { status: 'DONE', position: 2 });

      board.onDrop(drop([a], 1), 'DONE');
      expect(taskService.update).toHaveBeenLastCalledWith('p1', 't1', { status: 'DONE', position: 1 });

      board.onDrop(drop([], 0), 'DONE');
      expect(taskService.update).toHaveBeenLastCalledWith('p1', 't1', { status: 'DONE', position: 3 });
    });

    it('keeps the order of cards that share a position: the oldest first', () => {
      taskService.update.mockReturnValue(of({}));
      tasks.set([moved, card('new', 'DONE', 0, { createdAt: '2026-12-02T10:00:00.000Z' }), card('old', 'DONE', 0)]);

      board.onDrop(drop(board.getColumnTasks('DONE'), 1), 'DONE');

      expect(board.getColumnTasks('DONE').map((t) => t.id)).toEqual(['old', 'new']);
      expect(lastPlaces()).toEqual(['old:DONE:0', 't1:DONE:1', 'new:DONE:2']);
    });

    it('does nothing when the card goes back to where it was', () => {
      board.onDrop(drop([moved], 0, true, 0), 'TODO');

      expect(taskService.applyPlaces).not.toHaveBeenCalled();
      expect(taskService.update).not.toHaveBeenCalled();
    });

    it('puts everything back and says why when the user cannot move it', () => {
      failWith(403);

      board.onDrop(drop(done(), 0), 'DONE');

      expect(lastPlaces()).toEqual(['t1:TODO:0', 'a:DONE:0', 'b:DONE:1', 'c:DONE:2']);
      expect(toast.error).toHaveBeenCalledWith('Solo puedes mover las tareas que creaste o que tienes asignadas.');
    });

    it('takes a card that no longer exists off the board', () => {
      failWith(404);

      board.onDrop(drop(done(), 2), 'DONE');

      expect(taskService.removeFromSocket).toHaveBeenCalledWith('t1');
      expect(toast.error).toHaveBeenCalledWith('Esta tarea ya no existe.');
    });

    it('puts everything back and leaves connection and server errors to the global notice', () => {
      failWith(500);

      board.onDrop(drop(done(), 2), 'DONE');

      expect(lastPlaces()).toEqual(['t1:TODO:0', 'a:DONE:0', 'b:DONE:1', 'c:DONE:2']);
      expect(toast.error).not.toHaveBeenCalled();
    });
  });

  describe('moving a card from its menu, as the keyboard does', () => {
    const done = () => tasks().filter((t) => t.status === 'DONE');
    beforeEach(() => taskService.update.mockReturnValue(of({})));

    it('offers every column but its own', () => {
      expect(board.otherColumns.TODO).toEqual(['BACKLOG', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']);
    });

    it('sends it to the end of another column, saves it and says where it is', () => {
      board.moveByKeyboard(moved, { status: 'DONE' });

      expect(lastPlaces()).toEqual(['a:DONE:0', 'b:DONE:1', 'c:DONE:2', 't1:DONE:3']);
      expect(taskService.update).toHaveBeenCalledWith('p1', 't1', { status: 'DONE', position: 3 });
      expect(announcer.announce).toHaveBeenCalledWith('«t1» movida a Completado, posición 4 de 4.');
    });

    it('moves it one place up or down in its own column', () => {
      const [, b] = done();

      board.moveByKeyboard(b, { offset: -1 });
      expect(lastPlaces()).toEqual(['b:DONE:0', 'a:DONE:1', 'c:DONE:2']);
      expect(taskService.update).toHaveBeenLastCalledWith('p1', 'b', { status: 'DONE', position: 0 });
      expect(announcer.announce).toHaveBeenLastCalledWith('«b»: posición 1 de 3 en Completado.');

      board.moveByKeyboard(b, { offset: 1 });   // the board as it was: the mock does not apply the places
      expect(lastPlaces()).toEqual(['a:DONE:0', 'c:DONE:1', 'b:DONE:2']);
      expect(taskService.update).toHaveBeenLastCalledWith('p1', 'b', { status: 'DONE', position: 2 });
    });

    it('does nothing past either end of the column', () => {
      const [a, , c] = done();

      board.moveByKeyboard(a, { offset: -1 });
      board.moveByKeyboard(c, { offset: 1 });

      expect(taskService.applyPlaces).not.toHaveBeenCalled();
      expect(taskService.update).not.toHaveBeenCalled();
    });

    it('moves among the cards the filters show, and saves its place in the whole column', () => {
      tasks.set([moved, card('a', 'DONE', 0, { priority: 'HIGH' }), card('b', 'DONE', 1, { priority: 'LOW' }), card('c', 'DONE', 2, { priority: 'HIGH' })]);
      board.filters.set({ priority: 'HIGH' });

      board.moveByKeyboard(done()[2], { offset: -1 });   // c, shown right below a

      expect(lastPlaces()).toEqual(['c:DONE:0', 'a:DONE:1', 'b:DONE:2']);
      expect(taskService.update).toHaveBeenCalledWith('p1', 'c', { status: 'DONE', position: 0 });
      expect(announcer.announce).toHaveBeenCalledWith('«c»: posición 1 de 2 en Completado.');
    });

    it('says so when the filters hide the card where it went', () => {
      taskService.applyPlaces.mockImplementationOnce((places: Array<{ id: string; status: TaskStatus; position: number }>) =>
        tasks.update((list) => list.map((t) => ({ ...t, ...places.find((p) => p.id === t.id) }))));
      tasks.set([card('t1', 'TODO', 0, { dueDate: '2020-01-01' })]);
      board.filters.set({ due: 'overdue' });   // a finished task is never overdue

      board.moveByKeyboard(tasks()[0], { status: 'DONE' });

      expect(announcer.announce).toHaveBeenCalledWith('«t1» movida a Completado. Los filtros la ocultan.');
    });

    it('puts it back and says why when the API refuses the move', () => {
      failWith(403);

      board.moveByKeyboard(moved, { status: 'DONE' });

      expect(lastPlaces()).toEqual(['t1:TODO:0', 'a:DONE:0', 'b:DONE:1', 'c:DONE:2']);
      expect(toast.error).toHaveBeenCalledWith('Solo puedes mover las tareas que creaste o que tienes asignadas.');
    });
  });

  it('lets a member drag only the cards they created or are assigned to, and an admin any of them', () => {
    const mine     = card('m', 'TODO', 0, { creatorId: 'u1' });
    const assigned = card('s', 'TODO', 1, { assignees: [{ userId: 'u1', user: { id: 'u1', name: 'Ana', avatarUrl: null } }] });
    const others   = card('o', 'TODO', 2);

    signIn('u1', 'MEMBER');
    expect([mine, assigned, others].map((t) => board.canMove(t))).toEqual([true, true, false]);

    signIn('u1', 'ADMIN');
    expect(board.canMove(others)).toBe(true);
  });
});
