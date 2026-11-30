import { Component, Input, OnInit, OnDestroy } from '@angular/core';
import { StatsService } from '../../services/stats.service';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';

const STATUS_LABELS: Record<string, string> = {
  BACKLOG: 'Backlog', TODO: 'Por hacer',
  IN_PROGRESS: 'En progreso', IN_REVIEW: 'En revisión', DONE: 'Completado',
};
const STATUS_ORDER = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
const STATUS_COLORS: Record<string, string> = {
  BACKLOG: '#94a3b8', TODO: '#6366f1',
  IN_PROGRESS: '#f59e0b', IN_REVIEW: '#8b5cf6', DONE: '#22c55e',
};
const PRIORITY_LABELS: Record<string, string> = {
  LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta', CRITICAL: 'Crítica',
};
const PRIORITY_ORDER = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const PRIORITY_COLORS: Record<string, string> = {
  LOW: '#94a3b8', MEDIUM: '#6366f1', HIGH: '#f59e0b', CRITICAL: '#ef4444',
};

@Component({
  selector: 'app-project-stats',
  standalone: true,
  imports: [InitialsPipe, LoadErrorComponent],
  templateUrl: './project-stats.component.html',
})
export class ProjectStatsComponent implements OnInit, OnDestroy {
  @Input() projectId!: string;

  readonly STATUS_LABELS   = STATUS_LABELS;
  readonly STATUS_ORDER    = STATUS_ORDER;
  readonly STATUS_COLORS   = STATUS_COLORS;
  readonly PRIORITY_LABELS = PRIORITY_LABELS;
  readonly PRIORITY_ORDER  = PRIORITY_ORDER;
  readonly PRIORITY_COLORS = PRIORITY_COLORS;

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

  pct(value: number, total: number): string {
    if (!total) return '0%';
    return `${Math.round((value / total) * 100)}%`;
  }
}
