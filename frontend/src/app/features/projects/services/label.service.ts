import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
import { ILabel } from '../../../shared/interfaces/label.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class LabelService {
  private url(projectId: string) { return `${environment.apiUrl}/projects/${projectId}/labels`; }

  readonly labels = signal<ILabel[]>([]);

  constructor(private http: HttpClient) {}

  load(projectId: string) {
    return this.http.get<IApiResponse<ILabel[]>>(this.url(projectId)).pipe(
      tap((res) => this.labels.set(res.data ?? []))
    );
  }

  create(projectId: string, name: string, color: string) {
    return this.http.post<IApiResponse<ILabel>>(this.url(projectId), { name, color }).pipe(
      tap((res) => { if (res.data) this.labels.update((l) => [...l, res.data!]); })
    );
  }

  update(projectId: string, labelId: string, name: string, color: string) {
    return this.http.patch<IApiResponse<ILabel>>(`${this.url(projectId)}/${labelId}`, { name, color }).pipe(
      tap((res) => {
        if (res.data) this.labels.update((l) => l.map((x) => (x.id === labelId ? res.data! : x)));
      })
    );
  }

  delete(projectId: string, labelId: string) {
    return this.http.delete(`${this.url(projectId)}/${labelId}`).pipe(
      tap(() => this.labels.update((l) => l.filter((x) => x.id !== labelId)))
    );
  }

  addToTask(projectId: string, labelId: string, taskId: string) {
    return this.http.post(`${this.url(projectId)}/${labelId}/tasks/${taskId}`, {});
  }

  removeFromTask(projectId: string, labelId: string, taskId: string) {
    return this.http.delete(`${this.url(projectId)}/${labelId}/tasks/${taskId}`);
  }
}
