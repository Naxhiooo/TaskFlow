import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { finalize, tap } from 'rxjs';
import { IComment, ICreateCommentRequest, IUpdateCommentRequest } from '../../../shared/interfaces/comment.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class CommentService {
  comments = signal<IComment[]>([]);
  loading  = signal(false);

  constructor(private http: HttpClient) {}

  private url(projectId: string, taskId: string): string {
    return `${environment.apiUrl}/projects/${projectId}/tasks/${taskId}/comments`;
  }

  loadByTask(projectId: string, taskId: string) {
    this.loading.set(true);
    return this.http.get<IApiResponse<IComment[]>>(this.url(projectId, taskId)).pipe(
      tap((res) => this.comments.set(res.data ?? [])),
      finalize(() => this.loading.set(false)),
    );
  }

  create(projectId: string, taskId: string, dto: ICreateCommentRequest) {
    return this.http.post<IApiResponse<IComment>>(this.url(projectId, taskId), dto).pipe(
      tap((res) => {
        if (res.data) this.comments.update((list) => [...list, res.data!]);
      }),
    );
  }

  update(projectId: string, taskId: string, commentId: string, dto: IUpdateCommentRequest) {
    return this.http.patch<IApiResponse<IComment>>(`${this.url(projectId, taskId)}/${commentId}`, dto).pipe(
      tap((res) => {
        if (res.data) this.comments.update((list) =>
          list.map((c) => (c.id === commentId ? res.data! : c))
        );
      }),
    );
  }

  delete(projectId: string, taskId: string, commentId: string) {
    return this.http
      .delete(`${this.url(projectId, taskId)}/${commentId}`)
      .pipe(tap(() => this.comments.update((list) => list.filter((c) => c.id !== commentId))));
  }

  clear(): void { this.comments.set([]); }
}
