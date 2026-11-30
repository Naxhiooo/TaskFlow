import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, catchError, finalize, tap } from 'rxjs';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

export interface IMemberWorkload {
  userId: string;
  name: string;
  avatarUrl: string | null;
  activeTasks: number;
  totalTasks: number;
}

export interface IProjectStats {
  totalTasks: number;
  /** Tasks moved to DONE in the last 7 days that are still there. */
  completedLast7Days: number;
  tasksByStatus: Record<string, number>;
  tasksByPriority: Record<string, number>;
  memberWorkload: IMemberWorkload[];
}

@Injectable({ providedIn: 'root' })
export class StatsService {
  readonly stats  = signal<IProjectStats | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  constructor(private http: HttpClient) {}

  load(projectId: string) {
    this.loading.set(true);
    this.loadError.set(false);
    return this.http
      .get<IApiResponse<IProjectStats>>(`${environment.apiUrl}/projects/${projectId}/stats`)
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
