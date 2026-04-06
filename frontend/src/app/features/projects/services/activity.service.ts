import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
import { IActivity, IActivityPage } from '../../../shared/interfaces/activity.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class ActivityService {
  readonly items    = signal<IActivity[]>([]);
  readonly total    = signal(0);
  readonly page     = signal(1);
  readonly hasMore  = signal(false);
  readonly loading  = signal(false);

  constructor(private http: HttpClient) {}

  load(projectId: string, page = 1) {
    this.loading.set(true);
    return this.http
      .get<IApiResponse<IActivityPage>>(
        `${environment.apiUrl}/projects/${projectId}/activity?page=${page}&limit=20`
      )
      .pipe(
        tap((res) => {
          const data = res.data!;
          this.items.update((prev) => page === 1 ? data.items : [...prev, ...data.items]);
          this.total.set(data.total);
          this.page.set(data.page);
          this.hasMore.set(data.page < data.pages);
          this.loading.set(false);
        })
      );
  }

  exportCsv(projectId: string): void {
    const url = `${environment.apiUrl}/projects/${projectId}/activity/export`;
    const a = document.createElement('a');
    a.href = url;
    a.download = 'actividad.csv';
    // Include auth token via a fetch-then-blob approach
    fetch(url, { headers: { Authorization: `Bearer ${localStorage.getItem('tf_access_token') ?? ''}` } })
      .then((r) => r.blob())
      .then((blob) => {
        a.href = URL.createObjectURL(blob);
        a.click();
        URL.revokeObjectURL(a.href);
      });
  }

  reset(): void {
    this.items.set([]);
    this.total.set(0);
    this.page.set(1);
    this.hasMore.set(false);
  }
}
