import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { of, throwError } from 'rxjs';
import { KanbanBoardComponent } from './kanban-board.component';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ITask } from '../../../../shared/interfaces/task.interface';

describe('KanbanBoardComponent.onDrop', () => {
  const taskService = { updateFromSocket: vi.fn(), removeFromSocket: vi.fn(), update: vi.fn() };
  const toast = { error: vi.fn() };
  const task = { id: 't1', status: 'TODO', position: 0 } as ITask;
  let board: KanbanBoardComponent;

  /** A card dropped on another column (or the same one) at `currentIndex`. */
  const drop = (sameColumn: boolean, previousIndex: number, currentIndex: number) => {
    const container = {};
    return {
      item: { data: task }, container, previousContainer: sameColumn ? container : {}, previousIndex, currentIndex,
    } as unknown as CdkDragDrop<ITask[]>;
  };
  const failWith = (status: number) => taskService.update.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [KanbanBoardComponent],
      providers: [
        { provide: TaskService, useValue: taskService },
        { provide: ProjectService, useValue: {} },
        { provide: AuthService, useValue: {} },
        { provide: ToastService, useValue: toast },
      ],
    });
    // Only the drop logic: no template, so none of the board's children.
    TestBed.overrideComponent(KanbanBoardComponent, { set: { template: '', imports: [] } });
    board = TestBed.createComponent(KanbanBoardComponent).componentInstance;
    board.projectId = 'p1';
  });

  it('moves the card at once and saves the move', () => {
    taskService.update.mockReturnValue(of({}));

    board.onDrop(drop(false, 0, 2), 'DONE');

    expect(taskService.updateFromSocket).toHaveBeenCalledWith({ id: 't1', status: 'DONE', position: 2 });
    expect(taskService.update).toHaveBeenCalledWith('p1', 't1', { status: 'DONE', position: 2 });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('does nothing when the card goes back to where it was', () => {
    board.onDrop(drop(true, 1, 1), 'TODO');

    expect(taskService.updateFromSocket).not.toHaveBeenCalled();
    expect(taskService.update).not.toHaveBeenCalled();
  });

  it('puts the card back and says why when the user cannot move it', () => {
    failWith(403);

    board.onDrop(drop(false, 0, 2), 'DONE');

    expect(taskService.updateFromSocket).toHaveBeenLastCalledWith({ id: 't1', status: 'TODO', position: 0 });
    expect(toast.error).toHaveBeenCalledWith('Solo puedes mover las tareas que creaste o que tienes asignadas.');
  });

  it('takes a card that no longer exists off the board', () => {
    failWith(404);

    board.onDrop(drop(false, 0, 2), 'DONE');

    expect(taskService.removeFromSocket).toHaveBeenCalledWith('t1');
    expect(toast.error).toHaveBeenCalledWith('Esta tarea ya no existe.');
  });

  it('puts the card back and leaves connection and server errors to the global notice', () => {
    failWith(500);

    board.onDrop(drop(false, 0, 2), 'DONE');

    expect(taskService.updateFromSocket).toHaveBeenLastCalledWith({ id: 't1', status: 'TODO', position: 0 });
    expect(toast.error).not.toHaveBeenCalled();
  });
});
