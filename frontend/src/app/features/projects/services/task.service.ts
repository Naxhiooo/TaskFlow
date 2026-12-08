import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { EMPTY, catchError, finalize, map, tap } from 'rxjs';
import {
  IBulkTaskChange,
  IMyTask,
  ITask,
  ICreateTaskRequest,
  IUpdateTaskRequest,
  ITaskFilters,
} from '../../../shared/interfaces/task.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

type TaskChange = Partial<ITask> & { id: string };

/**
 * Whether `incoming` is an older version of the task than `current`. The answer to a request and the socket
 * event of the same change (or of a later one) can arrive in either order; updatedAt only moves forward. A
 * change without a version (a card moved here, before it is saved) always applies.
 */
const isOlder = (incoming: TaskChange, current: ITask): boolean =>
  !!incoming.updatedAt && !!current.updatedAt && Date.parse(incoming.updatedAt) < Date.parse(current.updatedAt);

@Injectable({ providedIn: 'root' })
export class TaskService {
  tasks   = signal<ITask[]>([]);
  loading = signal(false);
  /** Loading the board failed: it shows the error with a way to retry. */
  readonly loadError = signal(false);
  /** The project on the board: an answer for another one (it changed while loading) is dropped. */
  private boardProject: string | null = null;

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

    this.boardProject = projectId;
    this.loading.set(true);
    this.loadError.set(false);
    return this.http.get<IApiResponse<ITask[]>>(this.url(projectId), { params }).pipe(
      tap((res) => { if (projectId === this.boardProject) this.tasks.set(res.data ?? []); }),
      catchError(() => { this.loadError.set(true); return EMPTY; }),
      finalize(() => this.loading.set(false)),
    );
  }

  /** "Mis tareas": the open tasks assigned to the user, across their projects, the soonest due first. */
  loadMine() {
    return this.http.get<IApiResponse<IMyTask[]>>(`${environment.apiUrl}/tasks`, { params: { assignee: 'me' } })
      .pipe(map((res) => res.data ?? []));
  }

  /** Reads the board again without showing it as loading (after a reconnection); a failure leaves it as it is. */
  refresh(projectId: string) {
    return this.http.get<IApiResponse<ITask[]>>(this.url(projectId)).pipe(
      tap((res) => { if (projectId === this.boardProject) this.tasks.set(res.data ?? []); }),
      catchError(() => EMPTY),
    );
  }

  create(projectId: string, dto: ICreateTaskRequest) {
    return this.http.post<IApiResponse<ITask>>(this.url(projectId), dto).pipe(
      tap((res) => { if (res.data) this.upsert(res.data); })
    );
  }

  update(projectId: string, taskId: string, dto: IUpdateTaskRequest) {
    return this.http.put<IApiResponse<ITask>>(`${this.url(projectId)}/${taskId}`, dto).pipe(
      tap((res) => { if (res.data) this.merge(res.data); })
    );
  }

  /** Reads one task again and puts that version on the board. */
  reload(projectId: string, taskId: string) {
    return this.http.get<IApiResponse<ITask>>(`${this.url(projectId)}/${taskId}`).pipe(
      tap((res) => { if (res.data) this.merge(res.data); })
    );
  }

  /** Deleting archives the task: `restore` brings it back until the purge, 30 days later. */
  delete(projectId: string, taskId: string) {
    return this.http.delete(`${this.url(projectId)}/${taskId}`).pipe(
      tap(() => this.tasks.update((list) => list.filter((t) => t.id !== taskId)))
    );
  }

  restore(projectId: string, taskId: string) {
    return this.http.post<IApiResponse<ITask>>(`${this.url(projectId)}/${taskId}/restore`, {}).pipe(
      tap((res) => { if (res.data && projectId === this.boardProject) this.upsert(res.data); })
    );
  }

  /**
   * One change to several tasks at once, all of them or none (the list's selection). Answers the tasks that changed,
   * already applied to the board; those that already were so are left out.
   */
  bulkUpdate(projectId: string, taskIds: string[], change: IBulkTaskChange) {
    return this.http.patch<IApiResponse<ITask[]>>(`${this.url(projectId)}/bulk`, { taskIds, ...change }).pipe(
      map((res) => res.data ?? []),
      tap((tasks) => this.tasks.update((list) => tasks.reduce((board, task) => this.merged(board, task), list))),
    );
  }

  /** Deletes (archives) several tasks at once, all of them or none: `bulkRestore` brings them back until the purge. */
  bulkDelete(projectId: string, taskIds: string[]) {
    return this.http.delete(`${this.url(projectId)}/bulk`, { body: { taskIds } }).pipe(
      tap(() => {
        const gone = new Set(taskIds);
        this.tasks.update((list) => list.filter((t) => !gone.has(t.id)));
      }),
    );
  }

  bulkRestore(projectId: string, taskIds: string[]) {
    return this.http.post<IApiResponse<ITask[]>>(`${this.url(projectId)}/bulk/restore`, { taskIds }).pipe(
      map((res) => res.data ?? []),
      tap((tasks) => { if (projectId === this.boardProject) tasks.forEach((task) => this.upsert(task)); }),
    );
  }

  /** A new task: someone else's, or this user's own, whichever arrives first, the event or the answer. */
  addFromSocket(task: ITask): void {
    this.upsert(task);
  }

  updateFromSocket(change: TaskChange): void {
    this.merge(change);
  }

  removeFromSocket(taskId: string): void {
    this.tasks.update((list) => list.filter((t) => t.id !== taskId));
  }

  /**
   * Places of tasks on the board: those a move shifted in their column (the API sends them to every board of the
   * project), or the cards a move here changes before it is saved. A place has no version: it always applies.
   */
  applyPlaces(places: Array<Pick<ITask, 'id' | 'position'> & Partial<Pick<ITask, 'status'>>>): void {
    const byId = new Map(places.map((place) => [place.id, place]));
    this.tasks.update((list) => list.map((t) => (byId.has(t.id) ? { ...t, ...byId.get(t.id) } : t)));
  }

  /** Adds the task, or applies this version of it if it is already on the board. */
  private upsert(task: ITask): void {
    this.tasks.update((list) => (list.some((t) => t.id === task.id) ? this.merged(list, task) : [...list, task]));
  }

  /** Applies a version of a task on the board. One no longer on it (deleted meanwhile) does not come back. */
  private merge(change: TaskChange): void {
    this.tasks.update((list) => this.merged(list, change));
  }

  private merged(list: ITask[], change: TaskChange): ITask[] {
    return list.map((t) => (t.id === change.id && !isOlder(change, t) ? { ...t, ...change } : t));
  }
}
