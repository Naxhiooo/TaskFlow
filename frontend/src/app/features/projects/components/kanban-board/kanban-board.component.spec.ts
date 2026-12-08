import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { of, throwError } from 'rxjs';
import { KanbanBoardComponent } from './kanban-board.component';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ITask, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { IProject, ProjectRole } from '../../../../shared/interfaces/project.interface';

const card = (id: string, status: TaskStatus, position: number, extra: Partial<ITask> = {}) =>
  ({ id, status, position, createdAt: '2026-12-01T10:00:00.000Z', creatorId: 'someone', ...extra }) as ITask;

describe('KanbanBoardComponent', () => {
  const tasks = signal<ITask[]>([]);
  const taskService = { tasks, applyPlaces: vi.fn(), removeFromSocket: vi.fn(), update: vi.fn() };
  const selected = signal<IProject | null>(null);
  const currentUser = signal<{ id: string } | null>(null);
  const toast = { error: vi.fn() };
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
