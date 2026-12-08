import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, Observable, catchError, finalize, map, tap } from 'rxjs';
import { IActivity, IActivityPage } from '../../../shared/interfaces/activity.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

/** The state of one feed: each app-activity-feed provides its own (the project's, and a task's history in its modal). */
@Injectable()
export class ActivityService {
  readonly items    = signal<IActivity[]>([]);
  readonly total    = signal(0);
  readonly page     = signal(1);
  readonly hasMore  = signal(false);
  readonly loading  = signal(false);
  /** The first page failed to load. */
  readonly loadError = signal(false);

  constructor(private http: HttpClient) {}

  /** A page of the project's activity, or with `entityId` of one task's history. */
  load(projectId: string, page = 1, entityId?: string) {
    this.loading.set(true);
    if (page === 1) this.loadError.set(false);
    const params: Record<string, string | number> = { page, limit: 20, ...(entityId && { entityId }) };
    return this.http
      .get<IApiResponse<IActivityPage>>(`${environment.apiUrl}/projects/${projectId}/activity`, { params })
      .pipe(
        tap((res) => {
          const data = res.data!;
          this.items.update((prev) => page === 1 ? data.items : [...prev, ...data.items]);
          this.total.set(data.total);
          this.page.set(data.page);
          this.hasMore.set(data.page < data.pages);
        }),
        // A failed first page shows an error; a failed next page leaves the list and its button as they were.
        catchError(() => { if (page === 1) this.loadError.set(true); return EMPTY; }),
        finalize(() => this.loading.set(false)),
      );
  }

  // Through HttpClient like every other request, so an expired token is renewed and failures are reported.
  exportCsv(projectId: string): Observable<void> {
    return this.http
      .get(`${environment.apiUrl}/projects/${projectId}/activity/export`, { responseType: 'blob' })
      .pipe(map((blob) => {
        // Some browsers only download from a link that is in the document, and once the download started.
        const href = URL.createObjectURL(blob);
        const a = Object.assign(document.createElement('a'), { href, download: 'actividad.csv' });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 1000);
      }));
  }

  reset(): void {
    this.loadError.set(false);
    this.items.set([]);
    this.total.set(0);
    this.page.set(1);
    this.hasMore.set(false);
  }
}
