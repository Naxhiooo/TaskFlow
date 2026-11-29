import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { EMPTY, catchError, finalize, tap } from 'rxjs';
import {
  ITask,
  ICreateTaskRequest,
  IUpdateTaskRequest,
  ITaskFilters,
} from '../../../shared/interfaces/task.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class TaskService {
  tasks   = signal<ITask[]>([]);
  loading = signal(false);
  /** Loading the board failed: it shows the error with a way to retry. */
  readonly loadError = signal(false);

  constructor(private http: HttpClient) {}

  private url(projectId: string): string {
    return `${environment.apiUrl}/projects/${projectId}/tasks`;
  }

  loadByProject(projectId: string, filters?: ITaskFilters) {
    let params = new HttpParams();
    if (filters?.status)     params = params.set('status', filters.status);
    if (filters?.priority)   params = params.set('priority', filters.priority);
    if (filters?.assigneeId) params = params.set('assigneeId', filters.assigneeId);
    if (filters?.search)     params = params.set('search', filters.search);

    this.loading.set(true);
    this.loadError.set(false);
    return this.http.get<IApiResponse<ITask[]>>(this.url(projectId), { params }).pipe(
      tap((res) => this.tasks.set(res.data ?? [])),
      catchError(() => { this.loadError.set(true); return EMPTY; }),
      finalize(() => this.loading.set(false)),
    );
  }

  create(projectId: string, dto: ICreateTaskRequest) {
    return this.http.post<IApiResponse<ITask>>(this.url(projectId), dto).pipe(
      tap((res) => {
        if (res.data) this.tasks.update((list) => [...list, res.data!]);
      })
    );
  }

  update(projectId: string, taskId: string, dto: IUpdateTaskRequest) {
    return this.http.put<IApiResponse<ITask>>(`${this.url(projectId)}/${taskId}`, dto).pipe(
      tap((res) => {
        if (res.data)
          this.tasks.update((list) => list.map((t) => (t.id === taskId ? res.data! : t)));
      })
    );
  }

  /** Reads one task again and puts that version on the board. */
  reload(projectId: string, taskId: string) {
    return this.http.get<IApiResponse<ITask>>(`${this.url(projectId)}/${taskId}`).pipe(
      tap((res) => {
        if (res.data) this.tasks.update((list) => list.map((t) => (t.id === taskId ? res.data! : t)));
      })
    );
  }

  delete(projectId: string, taskId: string) {
    return this.http.delete(`${this.url(projectId)}/${taskId}`).pipe(
      tap(() => this.tasks.update((list) => list.filter((t) => t.id !== taskId)))
    );
  }

  addFromSocket(task: ITask): void {
    this.tasks.update((list) => [...list, task]);
  }

  updateFromSocket(partial: Partial<ITask> & { id: string }): void {
    this.tasks.update((list) =>
      list.map((t) => (t.id === partial.id ? { ...t, ...partial } : t))
    );
  }

  removeFromSocket(taskId: string): void {
    this.tasks.update((list) => list.filter((t) => t.id !== taskId));
  }
}
