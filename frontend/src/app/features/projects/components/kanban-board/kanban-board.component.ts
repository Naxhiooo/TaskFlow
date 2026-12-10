import { Component, EventEmitter, Input, Injector, NgZone, Output, ViewChild, ElementRef, OnDestroy, afterNextRender, computed, inject, model, ChangeDetectionStrategy } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { CdkDragDrop, CdkDragMove, DragDropModule } from '@angular/cdk/drag-drop';
import { HttpErrorResponse } from '@angular/common/http';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { TaskCardComponent, TaskMove } from '../task-card/task-card.component';
import { KanbanFiltersComponent } from '../kanban-filters/kanban-filters.component';
import { StatusLabelPipe } from '../../../../shared/pipes/status-label.pipe';
import { ITask, ITaskFilters, TASK_STATUS_ORDER, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { localToday } from '../../../../shared/utils/date-only.utils';
import { canEditTask } from '../../../../shared/utils/permissions';
import { matchesFilters } from '../../utils/task-filters';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

const SCROLL_ZONE = 80;  // px from edge that activates auto-scroll
const MAX_SPEED   = 18;  // max px scrolled per animation frame

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** The order of a column, the API's: by position, and the oldest first when two share one. */
const byPlace = (a: ITask, b: ITask): number =>
  a.position - b.position || compare(a.createdAt, b.createdAt) || compare(a.id, b.id);

/**
 * Where a card dropped at `index` of a column as shown goes in the whole column (both without the card): right
 * before the card it was dropped above, else right after the card it was dropped below, else at the end.
 */
const placeInColumn = (column: ITask[], shown: ITask[], index: number): number => {
  const indexOf = (task: ITask | undefined) => (task ? column.findIndex((t) => t.id === task.id) : -1);
  const next = indexOf(shown[index]);
  if (next >= 0) return next;
  const previous = indexOf(shown[index - 1]);
  return previous >= 0 ? previous + 1 : column.length;
};

@Component({
  selector: 'app-kanban-board',
  standalone: true,
  imports: [DragDropModule, TaskCardComponent, KanbanFiltersComponent, StatusLabelPipe, LoadErrorComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './kanban-board.component.html',
})
export class KanbanBoardComponent implements OnDestroy {
  @Input() projectId!: string;
  /** The project's page opens the task modal, which all of its views share. */
  @Output() openTask = new EventEmitter<ITask>();
  @Output() newTask  = new EventEmitter<TaskStatus>();
  /** The filters, which the page keeps: the list shares them. */
  readonly filters = model<ITaskFilters>({});

  @ViewChild('boardRef') boardRef!: ElementRef<HTMLElement>;

  readonly columns = TASK_STATUS_ORDER;
  /** The columns a card's menu can send it to: all but its own. */
  readonly otherColumns = Object.fromEntries(
    TASK_STATUS_ORDER.map((status) => [status, TASK_STATUS_ORDER.filter((s) => s !== status)]),
  ) as Record<TaskStatus, TaskStatus[]>;

  private readonly announcer   = inject(LiveAnnouncer);
  private readonly injector    = inject(Injector);
  private readonly statusLabel = new StatusLabelPipe();

  private dragging    = false;
  private scrollSpeed = 0;
  private rafId: number | null = null;

  constructor(
    public  taskService:    TaskService,
    public  projectService: ProjectService,
    private auth:           AuthService,
    private zone:           NgZone,
    private toast:          ToastService,
  ) {}

  ngOnDestroy(): void {
    this.stopScroll();
  }

  get members(): IProjectMember[] {
    return this.projectService.selected()?.members ?? [];
  }

  readonly filteredTasks = computed(() => {
    const filters = this.filters();
    const today   = localToday();
    return this.taskService.tasks().filter((task) => matchesFilters(task, filters, today));
  });

  /** The user and their role in the project. */
  private readonly me = computed(() => {
    const id = this.auth.currentUser()?.id ?? null;
    return { id, role: this.projectService.selected()?.members?.find((m) => m.userId === id)?.role ?? null };
  });

  getColumnTasks(status: TaskStatus): ITask[] {
    return this.filteredTasks().filter((t) => t.status === status).sort(byPlace);
  }

  /** Only the cards the user may change can be dragged: a MEMBER's own (the API refuses the rest). */
  canMove(task: ITask): boolean {
    const { id, role } = this.me();
    return canEditTask(role, id, task);
  }



  onDragStarted(): void {
    this.dragging = true;
  }

  onDragMoved(event: CdkDragMove): void {
    const board = this.boardRef?.nativeElement;
    if (!board) return;

    const rect       = board.getBoundingClientRect();
    const pointerX   = event.pointerPosition.x;
    const distLeft   = pointerX - rect.left;
    const distRight  = rect.right - pointerX;

    if (distLeft < SCROLL_ZONE && distLeft > 0) {
      // Near left edge → scroll left (negative)
      this.scrollSpeed = -this.calcSpeed(distLeft);
    } else if (distRight < SCROLL_ZONE && distRight > 0) {
      // Near right edge → scroll right (positive)
      this.scrollSpeed = this.calcSpeed(distRight);
    } else {
      this.scrollSpeed = 0;
    }

    if (this.scrollSpeed !== 0 && this.rafId === null) {
      this.startScrollLoop(board);
    }
  }

  onDragEnded(): void {
    this.stopScroll();
  }

  onCardClick(task: ITask): void {
    if (this.dragging) {
      this.dragging = false;
      return;
    }
    this.openEdit(task);
  }

  onDrop(event: CdkDragDrop<ITask[]>, targetStatus: TaskStatus): void {
    this.dragging = false;
    this.stopScroll();

    const task: ITask = event.item.data;
    const sameColumn  = event.previousContainer === event.container;

    if (sameColumn && event.previousIndex === event.currentIndex) return;

    // The drop index is in the column as shown, which the filters may cut down; the API wants the place in the
    // whole column. Both without the card.
    const shown = event.container.data.filter((t) => t.id !== task.id);
    this.place(task, targetStatus, placeInColumn(this.columnWithout(targetStatus, task), shown, event.currentIndex));
  }

  /**
   * Dragging without a mouse (WCAG 2.1.1): a card's menu sends it to the end of another column, or one place up or
   * down among the cards its column shows. A screen reader hears where it ended up, and the focus stays on it.
   */
  moveByKeyboard(task: ITask, move: TaskMove): void {
    let status = task.status;
    let index: number;
    if ('status' in move) {
      status = move.status;
      index  = this.columnWithout(status, task).length;
    } else {
      const shown = this.getColumnTasks(status);
      const from  = shown.findIndex((t) => t.id === task.id);
      const to    = from + move.offset;
      if (from < 0 || to < 0 || to >= shown.length) return;
      index = placeInColumn(this.columnWithout(status, task), shown.filter((t) => t.id !== task.id), to);
    }

    const column = this.place(task, status, index);
    this.announceMove(task, status, column, 'status' in move);
    // The move re-creates the card, or moves it in the page, and either loses the focus: it goes back to its menu.
    afterNextRender(() => this.boardRef?.nativeElement
      .querySelector<HTMLElement>(`[data-task-id="${task.id}"] .task-card-move`)?.focus(), { injector: this.injector });
  }

  /** The cards of a column in order, without `task`. */
  private columnWithout(status: TaskStatus, task: ITask): ITask[] {
    return this.taskService.tasks().filter((t) => t.status === status && t.id !== task.id).sort(byPlace);
  }

  /**
   * Puts the card at `index` of `status`'s whole column and saves it. The board shows the move at once, the column
   * numbered as the API numbers it; a failure puts it all back. Answers the column as it ends up.
   */
  private place(task: ITask, status: TaskStatus, index: number): ITask[] {
    const column = this.columnWithout(status, task);
    const before = [task, ...column].map(({ id, status, position }) => ({ id, status, position }));
    const after  = [...column.slice(0, index), task, ...column.slice(index)];
    this.taskService.applyPlaces(after.map(({ id }, position) => ({ id, status, position })));

    this.taskService.update(this.projectId, task.id, { status, position: index })
      .subscribe({
        error: (err: HttpErrorResponse) => {
          this.taskService.applyPlaces(before);
          if (isReportedGlobally(err)) return;
          if (err.status === 404) {
            this.taskService.removeFromSocket(task.id);
            this.toast.error('Esta tarea ya no existe.');
            return;
          }
          this.toast.error(err.status === 403
            ? 'Solo puedes mover las tareas que creaste o que tienes asignadas.'
            : 'No se pudo mover la tarea.');
        },
      });
    return after;
  }

  /** Where a moved card is now, in what its column shows; or that the filters hide it there. */
  private announceMove(task: ITask, status: TaskStatus, column: ITask[], toAnotherColumn: boolean): void {
    const label   = this.statusLabel.transform(status);
    const visible = new Set(this.filteredTasks().map((t) => t.id));
    if (!visible.has(task.id)) {
      void this.announcer.announce(`«${task.title}» movida a ${label}. Los filtros la ocultan.`);
      return;
    }
    const shown = column.filter((t) => visible.has(t.id));
    const place = `posición ${shown.findIndex((t) => t.id === task.id) + 1} de ${shown.length}`;
    void this.announcer.announce(toAnotherColumn ? `«${task.title}» movida a ${label}, ${place}.` : `«${task.title}»: ${place} en ${label}.`);
  }

  reload(): void {
    this.taskService.loadByProject(this.projectId).subscribe();
  }

  openCreate(status: TaskStatus): void {
    this.newTask.emit(status);
  }

  openEdit(task: ITask): void {
    this.openTask.emit(task);
  }

  // Returns speed (1–MAX_SPEED) based on distance from edge
  private calcSpeed(dist: number): number {
    return Math.max(1, Math.round(MAX_SPEED * (1 - dist / SCROLL_ZONE)));
  }

  // RAF loop runs outside Angular zone to avoid unnecessary change detection
  private startScrollLoop(board: HTMLElement): void {
    this.zone.runOutsideAngular(() => {
      const loop = () => {
        if (this.scrollSpeed === 0 || !this.dragging) {
          this.rafId = null;
          return;
        }
        board.scrollLeft += this.scrollSpeed;
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    });
  }

  private stopScroll(): void {
    this.scrollSpeed = 0;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
