import {
  Component, ElementRef, EventEmitter, Injector, Input, Output, afterNextRender, computed, effect, inject, model, signal, untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { KanbanFiltersComponent } from '../kanban-filters/kanban-filters.component';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { StatusLabelPipe } from '../../../../shared/pipes/status-label.pipe';
import { PriorityLabelPipe } from '../../../../shared/pipes/priority-label.pipe';
import { TextOnPipe } from '../../../../shared/pipes/text-on.pipe';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import {
  IBulkTaskChange, ITask, ITaskFilters, TASK_STATUS_ORDER, TaskPriority, TaskStatus,
} from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { isPastDue, localToday, toDateOnly } from '../../../../shared/utils/date-only.utils';
import { canEditTask } from '../../../../shared/utils/permissions';
import { matchesFilters } from '../../utils/task-filters';
import { IconComponent, IconName } from '../../../../shared/components/icon/icon.component';

export type TaskSortKey = 'dueDate' | 'priority' | 'status' | 'assignee';
export interface ITaskSort { key: TaskSortKey; dir: 'asc' | 'desc' }

const PRIORITY_RANK: Record<TaskPriority, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

/** The first assignee in alphabetical order, which is what the list sorts by. */
const firstAssignee = (task: ITask): string | null =>
  (task.assignees ?? []).map((a) => a.user.name).sort((a, b) => a.localeCompare(b, 'es'))[0] ?? null;

const sortValue = (task: ITask, key: TaskSortKey): string | number | null => {
  switch (key) {
    case 'dueDate':  return toDateOnly(task.dueDate);
    case 'priority': return PRIORITY_RANK[task.priority];
    case 'status':   return TASK_STATUS_ORDER.indexOf(task.status);
    case 'assignee': return firstAssignee(task);
  }
};

/**
 * Orders the tasks by one column. Tasks without a value for it (no due date, nobody assigned) go last in
 * either direction, and ties go by title.
 */
export const sortTasks = (tasks: ITask[], sort: ITaskSort): ITask[] => {
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...tasks].sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
    } else {
      const order = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es');
      if (order !== 0) return order * sign;
    }
    return a.title.localeCompare(b.title, 'es');
  });
};

/** As many tasks as the API changes in one request. */
export const MAX_BULK = 500;

/** "1 tarea", "3 tareas". */
const tasksCount = (n: number): string => `${n} ${n === 1 ? 'tarea' : 'tareas'}`;

const statusLabel   = new StatusLabelPipe();
const priorityLabel = new PriorityLabelPipe();

/**
 * The project's tasks as a table that sorts by due date, priority, status or assignee. Several of them can be chosen
 * and changed at once: their status, priority or assignees, or deleted (with "Deshacer").
 */
@Component({
  selector: 'app-task-list',
  standalone: true,
  imports: [
    KanbanFiltersComponent, LoadErrorComponent, StatusLabelPipe, PriorityLabelPipe, TextOnPipe, DateFormatPipe, InitialsPipe,
    CdkMenuTrigger, CdkMenu, CdkMenuItem,
    IconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './task-list.component.html',
})
export class TaskListComponent {
  @Input() projectId!: string;
  /** The filters, which the page keeps: the board shares them. */
  readonly filters = model<ITaskFilters>({});
  /** The project's page opens the task modal, which all of its views share. */
  @Output() openTask = new EventEmitter<ITask>();
  @Output() newTask  = new EventEmitter<TaskStatus>();

  readonly columns: { key: TaskSortKey; label: string }[] = [
    { key: 'status',   label: 'Estado' },
    { key: 'priority', label: 'Prioridad' },
    { key: 'dueDate',  label: 'Vence' },
    { key: 'assignee', label: 'Asignados' },
  ];

  readonly sort = signal<ITaskSort>({ key: 'dueDate', dir: 'asc' });

  readonly rows = computed(() => {
    const filters = this.filters();
    const today   = localToday();
    return sortTasks(this.taskService.tasks().filter((task) => matchesFilters(task, filters, today)), this.sort());
  });

  readonly statuses = TASK_STATUS_ORDER;
  readonly priorities: TaskPriority[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

  private readonly auth      = inject(AuthService);
  private readonly toast     = inject(ToastService);
  private readonly confirm   = inject(ConfirmDialogService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly injector  = inject(Injector);
  private readonly host      = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The tasks ticked in the list, by ID. */
  private readonly ticked = signal<ReadonlySet<string>>(new Set());
  /** A change to the chosen tasks is on its way. */
  readonly busy = signal(false);

  /** The user and their role in the project. */
  private readonly me = computed(() => {
    const id = this.auth.currentUser()?.id ?? null;
    return { id, role: this.projectService.selected()?.members?.find((m) => m.userId === id)?.role ?? null };
  });

  /** The rows the user may change, which are the ones that can be chosen: a MEMBER's own (the API refuses the rest). */
  readonly choosable = computed(() => {
    const { id, role } = this.me();
    return this.rows().filter((task) => canEditTask(role, id, task));
  });

  /** What the actions apply to: the ticked tasks still in the list, and still the user's to change, in its order. */
  readonly chosen = computed(() => {
    const ticked = this.ticked();
    return this.choosable().filter((task) => ticked.has(task.id));
  });

  readonly allChosen = computed(() => this.choosable().length > 0 && this.chosen().length === this.choosable().length);

  /** The people assigned to any of the chosen tasks: those the bar can take off them. */
  readonly chosenAssignees = computed(() => {
    const people = new Map<string, string>();
    this.chosen().forEach((task) => task.assignees?.forEach((a) => people.set(a.userId, a.user.name)));
    return [...people].map(([userId, name]) => ({ userId, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });

  constructor(
    public taskService:    TaskService,
    public projectService: ProjectService,
  ) {
    // Other filters show other tasks: what was chosen may be out of sight, so the choice starts again.
    effect(() => {
      this.filters();
      untracked(() => this.ticked.set(new Set()));
    });
  }

  get members(): IProjectMember[] {
    return this.projectService.selected()?.members ?? [];
  }

  canChoose(task: ITask): boolean {
    const { id, role } = this.me();
    return canEditTask(role, id, task);
  }

  isChosen(task: ITask): boolean {
    return this.ticked().has(task.id) && this.canChoose(task);
  }

  toggle(task: ITask, on: boolean): void {
    this.ticked.update((ticked) => {
      const next = new Set(ticked);
      if (on) next.add(task.id); else next.delete(task.id);
      return next;
    });
  }

  /** Every task in the list that can be chosen, or none. */
  toggleAll(on: boolean): void {
    this.ticked.set(on ? new Set(this.choosable().map((task) => task.id)) : new Set());
  }

  clearSelection(): void {
    this.ticked.set(new Set());
    this.keepFocus();
  }

  setStatus(status: TaskStatus): void {
    this.apply({ status }, (n) => `${tasksCount(n)} en «${statusLabel.transform(status)}».`);
  }

  setPriority(priority: TaskPriority): void {
    this.apply({ priority }, (n) => `Prioridad «${priorityLabel.transform(priority)}» en ${tasksCount(n)}.`);
  }

  assign(userId: string, name: string): void {
    this.apply({ assign: userId }, (n) => `Se asignó a ${name} en ${tasksCount(n)}.`);
  }

  unassign(userId: string, name: string): void {
    this.apply({ unassign: userId }, (n) => `Se quitó a ${name} de ${tasksCount(n)}.`);
  }

  /** The chosen tasks go to the 30-day bin, all at once; "Deshacer" brings them all back. */
  async deleteChosen(): Promise<void> {
    const tasks = this.chosen();
    if (!this.canApply(tasks)) return;
    const one = tasks.length === 1;
    const confirmed = await this.confirm.confirm({
      title:        one ? 'Eliminar tarea' : `Eliminar ${tasksCount(tasks.length)}`,
      message:      one
        ? `¿Eliminar "${tasks[0].title}"? Podrás deshacerlo justo después; a los 30 días se borra para siempre.`
        : `¿Eliminar las ${tasksCount(tasks.length)} elegidas? Podrás deshacerlo justo después; a los 30 días se borran para siempre.`,
      confirmLabel: one ? 'Eliminar tarea' : `Eliminar ${tasksCount(tasks.length)}`,
    });
    if (!confirmed) return;

    const projectId = this.projectId;
    const ids = tasks.map((task) => task.id);
    this.busy.set(true);
    this.taskService.bulkDelete(projectId, ids).subscribe({
      next: () => {
        this.busy.set(false);
        this.ticked.set(new Set());
        this.keepFocus();
        this.report(one ? 'Tarea eliminada.' : `${tasksCount(ids.length)} eliminadas.`, {
          label: 'Deshacer',
          run:   () => this.taskService.bulkRestore(projectId, ids).subscribe({
            next:  () => this.report(one ? 'Tarea restaurada.' : `${tasksCount(ids.length)} restauradas.`),
            error: (err: HttpErrorResponse) => this.failed(err, 'No se pudieron restaurar las tareas.'),
          }),
        });
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        this.failed(err, 'No se pudieron eliminar las tareas.');
      },
    });
  }

  /** One change to every chosen task, in one request: the API applies it to all of them or to none. */
  private apply(change: IBulkTaskChange, done: (count: number) => string): void {
    const tasks = this.chosen();
    if (!this.canApply(tasks)) return;
    this.busy.set(true);
    this.taskService.bulkUpdate(this.projectId, tasks.map((task) => task.id), change).subscribe({
      next: () => {
        this.busy.set(false);
        this.report(done(tasks.length));
        // A change can take them out of the list (a status the filters leave out), and the bar with them.
        this.keepFocus();
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        this.failed(err, 'No se pudieron cambiar las tareas.');
      },
    });
  }

  private canApply(tasks: ITask[]): boolean {
    if (!tasks.length || this.busy()) return false;
    if (tasks.length > MAX_BULK) {
      this.toast.error(`Puedes cambiar hasta ${MAX_BULK} tareas a la vez: elige menos.`);
      return false;
    }
    return true;
  }

  /** On screen and read aloud: the toasts are not announced. */
  private report(message: string, undo?: { label: string; run: () => void }): void {
    if (undo) this.toast.successWithAction(message, undo); else this.toast.success(message);
    this.announcer.announce(message);
  }

  /**
   * The API's reason when it has one for the person (a task gone, someone no longer a member). The list was out of
   * date then: it is read again.
   */
  private failed(err: HttpErrorResponse, fallback: string): void {
    if (isReportedGlobally(err)) return;
    const message = err.status === 403 ? 'Solo puedes cambiar tus propias tareas, y alguna de las elegidas ya no lo es.'
      : (err.status === 400 || err.status === 404) && typeof err.error?.message === 'string' ? err.error.message
      : fallback;
    this.toast.error(message);
    this.announcer.announce(message);
    if (err.status === 403 || err.status === 404) this.taskService.refresh(this.projectId).subscribe();
  }

  /**
   * Once the list shows the change: when the bar went away with the button that had the focus, the focus goes to
   * "elegir todas" (or, with no task left to choose, to "Nueva tarea") instead of to the page.
   */
  private keepFocus(): void {
    afterNextRender(() => {
      const host = this.host.nativeElement;
      if (host.contains(document.activeElement)) return;
      const all = host.querySelector<HTMLInputElement>('#task-list-all');
      (all && !all.disabled ? all : host.querySelector<HTMLElement>('.task-list-new'))?.focus();
    }, { injector: this.injector });
  }

  /** The same column again turns the order around. Priority starts with the most urgent. */
  sortBy(key: TaskSortKey): void {
    this.sort.update((current) => current.key === key
      ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: key === 'priority' ? 'desc' : 'asc' });
  }

  ariaSort(key: TaskSortKey): 'ascending' | 'descending' | 'none' {
    const sort = this.sort();
    if (sort.key !== key) return 'none';
    return sort.dir === 'asc' ? 'ascending' : 'descending';
  }

  sortIcon(key: TaskSortKey): IconName {
    const sort = this.sort();
    if (sort.key !== key) return 'chevrons-up-down';
    return sort.dir === 'asc' ? 'arrow-up' : 'arrow-down';
  }

  isOverdue(task: ITask): boolean {
    return task.status !== 'DONE' && isPastDue(task.dueDate);
  }

  reload(): void {
    this.taskService.loadByProject(this.projectId).subscribe();
  }
}
