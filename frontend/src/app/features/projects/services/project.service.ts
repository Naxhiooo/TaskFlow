import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { EMPTY, catchError, finalize, tap } from 'rxjs';
import {
  IArchivedProject,
  IProject,
  ICreateProjectRequest,
  IUpdateProjectRequest,
  IInviteMemberRequest,
} from '../../../shared/interfaces/project.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';
import { inlineErrors } from '../../../core/interceptors/error.interceptor';

@Injectable({ providedIn: 'root' })
export class ProjectService {
  private readonly url = `${environment.apiUrl}/projects`;

  projects  = signal<IProject[]>([]);
  /** The deleted projects the user owns, which they can still restore. */
  readonly archived = signal<IArchivedProject[]>([]);
  selected  = signal<IProject | null>(null);
  loading   = signal(false);
  /** Loading the list failed. */
  readonly loadError = signal(false);
  /** Loading `selected` failed: the HTTP status (0 without a connection), or null. */
  readonly selectedError = signal<number | null>(null);

  constructor(private http: HttpClient) {}

  // A failed load ends in loadError / selectedError, which the views show with a way to retry; the
  // caller gets no error.
  loadAll() {
    this.loading.set(true);
    this.loadError.set(false);
    return this.http.get<IApiResponse<IProject[]>>(this.url).pipe(
      tap((res) => this.projects.set(res.data ?? [])),
      catchError(() => { this.loadError.set(true); return EMPTY; }),
      finalize(() => this.loading.set(false)),
    );
  }

  loadById(id: string) {
    this.selectedError.set(null);
    return this.http.get<IApiResponse<IProject>>(`${this.url}/${id}`).pipe(
      tap((res) => this.selected.set(res.data ?? null)),
      catchError((err: HttpErrorResponse) => { this.selectedError.set(err.status); return EMPTY; }),
    );
  }

  create(dto: ICreateProjectRequest) {
    return this.http.post<IApiResponse<IProject>>(this.url, dto).pipe(
      tap((res) => {
        if (res.data) this.projects.update((list) => [res.data!, ...list]);
      })
    );
  }

  update(id: string, dto: IUpdateProjectRequest) {
    return this.http.put<IApiResponse<IProject>>(`${this.url}/${id}`, dto).pipe(
      tap((res) => {
        if (res.data) {
          this.projects.update((list) =>
            list.map((p) => (p.id === id ? { ...p, ...res.data } : p))
          );
        }
      })
    );
  }

  /** Deleting archives the project; the API asks for its name, typed again, as confirmation. */
  delete(id: string, confirmName: string) {
    return this.http.delete<IApiResponse<{ purgeAt: string }>>(`${this.url}/${id}`, { body: { confirmName } }).pipe(
      tap(() => this.projects.update((list) => list.filter((p) => p.id !== id)))
    );
  }

  loadArchived() {
    return this.http.get<IApiResponse<IArchivedProject[]>>(`${this.url}/archived`).pipe(
      tap((res) => this.archived.set(res.data ?? [])),
      catchError(() => EMPTY),
    );
  }

  restore(id: string) {
    return this.http.post(`${this.url}/${id}/restore`, {}).pipe(
      tap(() => this.archived.update((list) => list.filter((p) => p.id !== id)))
    );
  }

  // The member list shows these errors itself (inlineErrors).
  inviteMember(projectId: string, dto: IInviteMemberRequest) {
    return this.http.post<IApiResponse<{ emailSent: boolean }>>(`${this.url}/${projectId}/members`, dto, { context: inlineErrors() });
  }

  cancelInvitation(projectId: string, invitationId: string) {
    return this.http.delete(`${this.url}/${projectId}/invitations/${invitationId}`, { context: inlineErrors() });
  }

  /** Sends the invitation email again, with another 7 days to accept it. */
  resendInvitation(projectId: string, invitationId: string) {
    return this.http.post(`${this.url}/${projectId}/invitations/${invitationId}/resend`, {}, { context: inlineErrors() });
  }

  removeMember(projectId: string, userId: string) {
    return this.http.delete(`${this.url}/${projectId}/members/${userId}`);
  }

  // The member list shows these errors itself (inlineErrors).
  /** Only the owner: makes a member an ADMIN or a MEMBER. */
  changeMemberRole(projectId: string, userId: string, role: 'ADMIN' | 'MEMBER') {
    return this.http.patch(`${this.url}/${projectId}/members/${userId}`, { role }, { context: inlineErrors() });
  }

  /** Only the owner: hands the project over to another member and stays as ADMIN. */
  transferOwnership(projectId: string, userId: string) {
    return this.http.post(`${this.url}/${projectId}/transfer`, { userId }, { context: inlineErrors() });
  }

  /** Anyone but the owner leaves the project; it goes from their list. */
  leave(projectId: string) {
    return this.http.post(`${this.url}/${projectId}/leave`, {}, { context: inlineErrors() }).pipe(
      tap(() => this.projects.update((list) => list.filter((p) => p.id !== projectId)))
    );
  }

  acceptInvitation(token: string) {
    return this.http.post<IApiResponse<{ projectId: string }>>(`${this.url}/invitations/accept`, { token });
  }

  declineInvitation(token: string) {
    return this.http.post<IApiResponse<{ projectId: string }>>(`${this.url}/invitations/decline`, { token });
  }
}
