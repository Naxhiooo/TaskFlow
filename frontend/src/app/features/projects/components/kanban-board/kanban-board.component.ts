import { Component, Input, NgZone, ViewChild, ElementRef, OnDestroy, computed, signal } from '@angular/core';
import { CdkDragDrop, CdkDragMove, DragDropModule } from '@angular/cdk/drag-drop';
import { HttpErrorResponse } from '@angular/common/http';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { TaskCardComponent } from '../task-card/task-card.component';
import { TaskModalComponent } from '../task-modal/task-modal.component';
import { KanbanFiltersComponent } from '../kanban-filters/kanban-filters.component';
import { StatusLabelPipe } from '../../../../shared/pipes/status-label.pipe';
import { ITask, ITaskFilters, TASK_STATUS_ORDER, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';

const SCROLL_ZONE = 80;  // px from edge that activates auto-scroll
const MAX_SPEED   = 18;  // max px scrolled per animation frame

@Component({
  selector: 'app-kanban-board',
  standalone: true,
  imports: [DragDropModule, TaskCardComponent, TaskModalComponent, KanbanFiltersComponent, StatusLabelPipe, LoadErrorComponent],
  templateUrl: './kanban-board.component.html',
})
export class KanbanBoardComponent implements OnDestroy {
  @Input() projectId!: string;

  @ViewChild('boardRef') boardRef!: ElementRef<HTMLElement>;

  readonly columns = TASK_STATUS_ORDER;

  readonly modalOpen          = signal(false);
  readonly modalTask          = signal<ITask | null>(null);
  readonly modalDefaultStatus = signal<TaskStatus>('TODO');
  readonly activeFilters      = signal<ITaskFilters>({});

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

  get currentUserRole(): 'OWNER' | 'ADMIN' | 'MEMBER' {
    const uid  = this.auth.currentUser()?.id;
    const role = this.projectService.selected()?.members?.find((m) => m.userId === uid)?.role;
    return (role as 'OWNER' | 'ADMIN' | 'MEMBER') ?? 'MEMBER';
  }

  ngOnDestroy(): void {
    this.stopScroll();
  }

  get members(): IProjectMember[] {
    return this.projectService.selected()?.members ?? [];
  }

  readonly filteredTasks = computed(() => {
    const all     = this.taskService.tasks();
    const filters = this.activeFilters();

    return all.filter((t) => {
      if (filters.priority   && t.priority   !== filters.priority)   return false;
      if (filters.assigneeId && !t.assignees?.some((a) => a.userId === filters.assigneeId)) return false;
      if (filters.search     && !t.title.toLowerCase().includes(filters.search.toLowerCase())) return false;
      return true;
    });
  });

  getColumnTasks(status: TaskStatus): ITask[] {
    return this.filteredTasks()
      .filter((t) => t.status === status)
      .sort((a, b) => a.position - b.position);
  }

  onFiltersChange(filters: ITaskFilters): void {
    this.activeFilters.set(filters);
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

    const newPosition = event.currentIndex;

    // Optimistic update
    this.taskService.updateFromSocket({ id: task.id, status: targetStatus, position: newPosition });

    this.taskService.update(this.projectId, task.id, { status: targetStatus, position: newPosition })
      .subscribe({
        error: (err: HttpErrorResponse) => {
          this.taskService.updateFromSocket({ id: task.id, status: task.status, position: task.position });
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
  }

  reload(): void {
    this.taskService.loadByProject(this.projectId).subscribe();
  }

  openCreate(status: TaskStatus): void {
    this.modalTask.set(null);
    this.modalDefaultStatus.set(status);
    this.modalOpen.set(true);
  }

  openEdit(task: ITask): void {
    this.modalTask.set(task);
    this.modalOpen.set(true);
  }

  closeModal(): void {
    this.modalOpen.set(false);
    this.modalTask.set(null);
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
