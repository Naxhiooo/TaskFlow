import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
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
  completedThisWeek: number;
  tasksByStatus: Record<string, number>;
  tasksByPriority: Record<string, number>;
  memberWorkload: IMemberWorkload[];
}

@Injectable({ providedIn: 'root' })
export class StatsService {
  readonly stats  = signal<IProjectStats | null>(null);
  readonly loading = signal(false);

  constructor(private http: HttpClient) {}

  load(projectId: string) {
    this.loading.set(true);
    return this.http
      .get<IApiResponse<IProjectStats>>(`${environment.apiUrl}/projects/${projectId}/stats`)
      .pipe(tap((res) => {
        this.stats.set(res.data ?? null);
        this.loading.set(false);
      }));
  }

  reset(): void {
    this.stats.set(null);
  }
}
