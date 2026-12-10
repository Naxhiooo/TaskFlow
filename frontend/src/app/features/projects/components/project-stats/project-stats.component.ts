import { Component, EventEmitter, Input, OnInit, OnDestroy, Output, computed, signal, ChangeDetectionStrategy } from '@angular/core';
import { IMemberWorkload, IWeeklyFlow, StatsService } from '../../services/stats.service';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { ITaskFilters, TASK_STATUS_ORDER, TaskPriority, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

const STATUS_LABELS: Record<TaskStatus, string> = {
  BACKLOG: 'Backlog', TODO: 'Por hacer',
  IN_PROGRESS: 'En progreso', IN_REVIEW: 'En revisión', DONE: 'Completado',
};
const STATUS_COLORS: Record<TaskStatus, string> = {
  BACKLOG: '#94a3b8', TODO: '#6366f1',
  IN_PROGRESS: '#f59e0b', IN_REVIEW: '#8b5cf6', DONE: '#22c55e',
};
const PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta', CRITICAL: 'Crítica',
};
const PRIORITY_ORDER: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const PRIORITY_COLORS: Record<TaskPriority, string> = {
  LOW: '#94a3b8', MEDIUM: '#6366f1', HIGH: '#f59e0b', CRITICAL: '#ef4444',
};

/** "6 oct": a calendar day, read as such (UTC), never shifted by the time zone. */
const shortDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * The trend's vertical scale: a round top, with a gridline halfway. The halfway step is 1, 2 or 5 ×10ⁿ (also
 * 2.5 from the tens on, so the counts are whole and the bars do not sit too low). An empty trend still gets a
 * scale.
 */
export const trendScale = (weeks: IWeeklyFlow[]): { max: number; ticks: number[] } => {
  const highest = Math.max(0, ...weeks.flatMap((w) => [w.created, w.completed]));
  const half = Math.max(1, highest / 2);
  const magnitude = 10 ** Math.floor(Math.log10(half));
  const multiples = magnitude >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  const step = multiples.map((m) => m * magnitude).find((s) => s >= half) ?? 10 * magnitude;
  return { max: step * 2, ticks: [0, step, step * 2] };
};

@Component({
  selector: 'app-project-stats',
  standalone: true,
  imports: [InitialsPipe, LoadErrorComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './project-stats.component.html',
})
export class ProjectStatsComponent implements OnInit, OnDestroy {
  @Input() projectId!: string;
  /** Shows the tasks behind a figure, as a filtered list (the overdue ones, for example). */
  @Output() showTasks = new EventEmitter<ITaskFilters>();

  readonly STATUS_LABELS   = STATUS_LABELS;
  readonly STATUS_ORDER    = TASK_STATUS_ORDER;
  readonly STATUS_COLORS   = STATUS_COLORS;
  readonly PRIORITY_LABELS = PRIORITY_LABELS;
  readonly PRIORITY_ORDER  = PRIORITY_ORDER;
  readonly PRIORITY_COLORS = PRIORITY_COLORS;

  /** The week under the pointer (or the keyboard focus) in the trend. */
  readonly activeWeek = signal<number | null>(null);
  readonly scale = computed(() => trendScale(this.statsService.stats()?.weekly ?? []));

  constructor(public statsService: StatsService) {}

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    this.statsService.load(this.projectId).subscribe();
  }

  ngOnDestroy(): void {
    this.statsService.reset();
  }

  barWidth(value: number, total: number): string {
    if (!total) return '0%';
    return `${Math.round((value / total) * 100)}%`;
  }

  /** A bar's height in the trend, as a share of the scale. */
  barHeight(value: number): number {
    return (value / this.scale().max) * 100;
  }

  shortDay(day: string): string {
    return shortDay(day);
  }

  /** "17 – 23 nov" */
  weekRange(week: IWeeklyFlow): string {
    const [start, end] = [shortDay(week.start), shortDay(week.end)];
    const [startDay, startMonth] = start.split(' ');
    return startMonth === end.split(' ')[1] ? `${startDay} – ${end}` : `${start} – ${end}`;
  }

  /** "1 creada", "3 creadas" */
  count(value: number, singular: string): string {
    return `${value} ${value === 1 ? singular : `${singular}s`}`;
  }

  /** What a member's overdue count opens, for screen readers. */
  overdueLabel(member: IMemberWorkload): string {
    const tasks = member.overdueTasks === 1 ? 'la tarea vencida' : `las ${member.overdueTasks} tareas vencidas`;
    return `Ver ${tasks} de ${member.name}`;
  }

  weekSummary(week: IWeeklyFlow): string {
    return `Semana del ${this.weekRange(week)}: ${this.count(week.created, 'creada')}, ${this.count(week.completed, 'completada')}`;
  }
}
