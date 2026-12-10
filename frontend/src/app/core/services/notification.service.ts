import { Injectable, computed, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { finalize, tap } from 'rxjs';
import { INotification } from '../../shared/interfaces/notification.interface';
import { IApiResponse } from '../../shared/interfaces/api-response.interface';
import { environment } from '../../../environments/environment';

interface IInvitationResult { projectId: string; }

interface INotifPage { items: INotification[]; total: number; hasMore: boolean; }

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly url = `${environment.apiUrl}/notifications`;

  readonly notifications = signal<INotification[]>([]);
  readonly unreadCount   = computed(() => this.notifications().filter((n) => !n.read).length);
  readonly hasMore       = signal(false);
  readonly loadingMore   = signal(false);
  /** Whether the first page came (or failed): until then the bell shows a skeleton, not «Sin notificaciones». */
  readonly loaded        = signal(false);
  private currentPage    = 1;

  constructor(private http: HttpClient) {}

  load() {
    this.currentPage = 1;
    return this.http.get<IApiResponse<INotifPage>>(`${this.url}?page=1`).pipe(
      tap((res) => {
        this.notifications.set(res.data?.items ?? []);
        this.hasMore.set(res.data?.hasMore ?? false);
      }),
      finalize(() => this.loaded.set(true)),
    );
  }

  loadMore() {
    if (!this.hasMore() || this.loadingMore()) return;
    this.loadingMore.set(true);
    const nextPage = this.currentPage + 1;
    return this.http.get<IApiResponse<INotifPage>>(`${this.url}?page=${nextPage}`).pipe(
      tap((res) => {
        this.notifications.update((list) => [...list, ...(res.data?.items ?? [])]);
        this.hasMore.set(res.data?.hasMore ?? false);
        this.currentPage = nextPage;
      }),
      // Also after a failure, so the button can be pressed again.
      finalize(() => this.loadingMore.set(false)),
    );
  }

  markRead(id: string) {
    return this.http.patch(`${this.url}/${id}/read`, {}).pipe(
      tap(() => this.notifications.update((list) =>
        list.map((n) => (n.id === id ? { ...n, read: true } : n))
      ))
    );
  }

  markAllRead() {
    return this.http.patch(`${this.url}/read-all`, {}).pipe(
      tap(() => this.notifications.update((list) =>
        list.map((n) => ({ ...n, read: true }))
      ))
    );
  }

  addFromSocket(notification: INotification): void {
    this.notifications.update((list) => [notification, ...list]);
  }

  acceptInvitation(invitationId: string) {
    return this.http.post<IApiResponse<IInvitationResult>>(
      `${environment.apiUrl}/projects/invitations/${invitationId}/accept`, {}
    );
  }

  declineInvitation(invitationId: string) {
    return this.http.post<IApiResponse<IInvitationResult>>(
      `${environment.apiUrl}/projects/invitations/${invitationId}/decline`, {}
    );
  }

  removeById(id: string): void {
    this.notifications.update((list) => list.filter((n) => n.id !== id));
  }
}
