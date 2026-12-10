import { Component, OnInit, computed, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TaskService } from '../../../projects/services/task.service';
import { PriorityLabelPipe } from '../../../../shared/pipes/priority-label.pipe';
import { TextOnPipe } from '../../../../shared/pipes/text-on.pipe';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { IMyTask } from '../../../../shared/interfaces/task.interface';
import { addDays, localToday, toDateOnly } from '../../../../shared/utils/date-only.utils';
import { SOON_DAYS } from '../../../projects/utils/task-filters';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

export interface IDueGroups {
  overdue: IMyTask[];
  today:   IMyTask[];
  soon:    IMyTask[];
  noDate:  IMyTask[];
  /** Tasks due after the next 7 days: only counted. */
  later:   number;
}

/** "Mis tareas" by due day, on the user's own calendar: overdue, today, the next 7 days, and without a date. */
export const groupByDue = (tasks: IMyTask[], today = localToday()): IDueGroups => {
  const soonUntil = addDays(today, SOON_DAYS);
  const groups: IDueGroups = { overdue: [], today: [], soon: [], noDate: [], later: 0 };
  for (const task of tasks) {
    const due = toDateOnly(task.dueDate);
    if (!due) groups.noDate.push(task);
    else if (due < today) groups.overdue.push(task);
    else if (due === today) groups.today.push(task);
    else if (due <= soonUntil) groups.soon.push(task);
    else groups.later++;
  }
  return groups;
};

/** The dashboard's "Mis tareas": what is still open and assigned to the user, across their projects. */
@Component({
  selector: 'app-my-tasks',
  standalone: true,
  imports: [RouterLink, PriorityLabelPipe, TextOnPipe, DateFormatPipe, LoadErrorComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './my-tasks.component.html',
})
export class MyTasksComponent implements OnInit {
  readonly tasks     = signal<IMyTask[] | null>(null);
  readonly loadError = signal(false);

  readonly groups = computed(() => groupByDue(this.tasks() ?? []));
  readonly sections = computed(() => {
    const g = this.groups();
    return [
      { key: 'overdue', title: 'Vencidas',        tasks: g.overdue, overdue: true },
      { key: 'today',   title: 'Hoy',             tasks: g.today,   overdue: false },
      { key: 'soon',    title: 'Próximos 7 días', tasks: g.soon,    overdue: false },
      { key: 'noDate',  title: 'Sin fecha',       tasks: g.noDate,  overdue: false },
    ];
  });

  constructor(private taskService: TaskService) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loadError.set(false);
    this.taskService.loadMine().subscribe({
      next:  (tasks) => this.tasks.set(tasks),
      error: () => this.loadError.set(true),
    });
  }
}
