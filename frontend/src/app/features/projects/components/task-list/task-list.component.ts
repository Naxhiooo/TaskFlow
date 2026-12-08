import { Component, EventEmitter, Input, Output, computed, model, signal } from '@angular/core';
import { TaskService } from '../../services/task.service';
import { ProjectService } from '../../services/project.service';
import { KanbanFiltersComponent } from '../kanban-filters/kanban-filters.component';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { StatusLabelPipe } from '../../../../shared/pipes/status-label.pipe';
import { PriorityLabelPipe } from '../../../../shared/pipes/priority-label.pipe';
import { TextOnPipe } from '../../../../shared/pipes/text-on.pipe';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { ITask, ITaskFilters, TASK_STATUS_ORDER, TaskPriority, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { isPastDue, localToday, toDateOnly } from '../../../../shared/utils/date-only.utils';
import { matchesFilters } from '../../utils/task-filters';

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

/** The project's tasks as a table that sorts by due date, priority, status or assignee. */
@Component({
  selector: 'app-task-list',
  standalone: true,
  imports: [KanbanFiltersComponent, LoadErrorComponent, StatusLabelPipe, PriorityLabelPipe, TextOnPipe, DateFormatPipe, InitialsPipe],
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

  constructor(
    public taskService:    TaskService,
    public projectService: ProjectService,
  ) {}

  get members(): IProjectMember[] {
    return this.projectService.selected()?.members ?? [];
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

  sortIcon(key: TaskSortKey): string {
    const sort = this.sort();
    if (sort.key !== key) return '↕';
    return sort.dir === 'asc' ? '↑' : '↓';
  }

  isOverdue(task: ITask): boolean {
    return task.status !== 'DONE' && isPastDue(task.dueDate);
  }

  reload(): void {
    this.taskService.loadByProject(this.projectId).subscribe();
  }
}
