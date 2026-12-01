import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, catchError, finalize, tap } from 'rxjs';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { TaskPriority, TaskStatus } from '../../../shared/interfaces/task.interface';
import { environment } from '../../../../environments/environment';

export interface IMemberWorkload {
  userId: string;
  name: string;
  avatarUrl: string | null;
  activeTasks: number;
  totalTasks: number;
  /** Open tasks of theirs past the due day. */
  overdueTasks: number;
}

/** One week of the trend: calendar days, both ends included. */
export interface IWeeklyFlow {
  start: string;
  end: string;
  created: number;
  completed: number;
}

export interface IProjectStats {
  /** The user's today, YYYY-MM-DD: the day the overdue counts and the weeks are reckoned from. */
  today: string;
  totalTasks: number;
  /** Tasks moved to DONE in the last 7 days that are still there. */
  completedLast7Days: number;
  /** Open tasks past their due day. */
  overdueTasks: number;
  /** Open tasks due from today through the next 7 days. */
  dueSoonTasks: number;
  tasksByStatus: Partial<Record<TaskStatus, number>>;
  tasksByPriority: Partial<Record<TaskPriority, number>>;
  memberWorkload: IMemberWorkload[];
  /** The last 8 weeks, the oldest first; the last one ends today. */
  weekly: IWeeklyFlow[];
}

/** The user's time zone: the API reckons today, and the weeks, on their calendar. */
const timeZone = (): string | undefined => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; }
};

@Injectable({ providedIn: 'root' })
export class StatsService {
  readonly stats  = signal<IProjectStats | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  constructor(private http: HttpClient) {}

  load(projectId: string) {
    this.loading.set(true);
    this.loadError.set(false);
    const tz = timeZone();
    return this.http
      .get<IApiResponse<IProjectStats>>(`${environment.apiUrl}/projects/${projectId}/stats`, { params: tz ? { tz } : {} })
      .pipe(
        tap((res) => this.stats.set(res.data ?? null)),
        catchError(() => { this.loadError.set(true); return EMPTY; }),
        finalize(() => this.loading.set(false)),
      );
  }

  reset(): void {
    this.stats.set(null);
    this.loadError.set(false);
  }
}
