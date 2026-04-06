import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
import {
  IProject,
  ICreateProjectRequest,
  IUpdateProjectRequest,
  IInviteMemberRequest,
} from '../../../shared/interfaces/project.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class ProjectService {
  private readonly url = `${environment.apiUrl}/projects`;

  projects  = signal<IProject[]>([]);
  selected  = signal<IProject | null>(null);
  loading   = signal(false);

  constructor(private http: HttpClient) {}

  loadAll() {
    this.loading.set(true);
    return this.http.get<IApiResponse<IProject[]>>(this.url).pipe(
      tap((res) => {
        this.projects.set(res.data ?? []);
        this.loading.set(false);
      })
    );
  }

  loadById(id: string) {
    return this.http.get<IApiResponse<IProject>>(`${this.url}/${id}`).pipe(
      tap((res) => this.selected.set(res.data ?? null))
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

  delete(id: string) {
    return this.http.delete(`${this.url}/${id}`).pipe(
      tap(() => this.projects.update((list) => list.filter((p) => p.id !== id)))
    );
  }

  inviteMember(projectId: string, dto: IInviteMemberRequest) {
    return this.http.post(`${this.url}/${projectId}/members`, dto);
  }

  removeMember(projectId: string, userId: string) {
    return this.http.delete(`${this.url}/${projectId}/members/${userId}`);
  }

  acceptInvitation(token: string) {
    return this.http.post<IApiResponse<{ projectId: string }>>(`${this.url}/invitations/accept`, { token });
  }

  declineInvitation(token: string) {
    return this.http.post<IApiResponse<{ projectId: string }>>(`${this.url}/invitations/decline`, { token });
  }
}
