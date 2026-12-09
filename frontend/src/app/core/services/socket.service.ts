import { Injectable, OnDestroy, inject } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { Observable } from 'rxjs';
import { StorageService } from './storage.service';
import { SessionExpiredError, TokenRefreshService } from './token-refresh.service';
import { ITask } from '../../shared/interfaces/task.interface';
import { IComment } from '../../shared/interfaces/comment.interface';
import { INotification } from '../../shared/interfaces/notification.interface';
import { environment } from '../../../environments/environment';

/** Fresh tokens the API may still refuse before giving up until the next successful connection. */
const MAX_AUTH_RETRIES = 3;
const RETRY_MIN_MS     = 15_000;
const RETRY_MAX_MS     = 5 * 60_000;
const SERVER_CLOSE_GRACE_MS = 2_000;

/**
 * The session's one Socket.IO connection. The API checks the access token at the handshake and closes the
 * connection when that token expires, so the token is read again at every (re)connection, renewed when the
 * API refuses it, and the project rooms are joined again after reconnecting.
 */
@Injectable({ providedIn: 'root' })
export class SocketService implements OnDestroy {
  private readonly storage   = inject(StorageService);
  private readonly refresher = inject(TokenRefreshService);

  private client: Socket | null = null;
  private wanted = false;                       // between connect() and disconnect()
  private readonly rooms = new Set<string>();   // projects to be in, also after reconnecting
  private handshakeToken: string | null = null;
  private authRetries = 0;
  private retryDelay = RETRY_MIN_MS;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  /** Created once and without connecting, so views can listen before the session connects it. */
  private get socket(): Socket {
    return (this.client ??= this.create());
  }

  /** Whether the connection is up right now. */
  get connected(): boolean {
    return !!this.client?.connected;
  }

  connect(): void {
    this.wanted = true;
    if (!this.socket.connected) this.socket.connect();
  }

  disconnect(): void {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    this.rooms.clear();
    this.client?.disconnect();
  }

  joinProject(projectId: string): void {
    this.rooms.add(projectId);
    if (this.client?.connected) this.client.emit('project:join', projectId);
  }

  leaveProject(projectId: string): void {
    this.rooms.delete(projectId);
    if (this.client?.connected) this.client.emit('project:leave', projectId);
  }

  /** Every successful connection, the first one included. */
  onConnect(): Observable<void> { return this.listen<void>('connect'); }

  onTaskCreated(): Observable<ITask> { return this.listen('task:created'); }

  onTaskUpdated(): Observable<Partial<ITask> & { id: string }> { return this.listen('task:updated'); }

  onTaskDeleted(): Observable<string> { return this.listen('task:deleted'); }

  /** After a move, the new places of the other tasks of that column. */
  onTaskPositions(): Observable<Array<{ id: string; position: number }>> { return this.listen('task:positions'); }

  onCommentCreated(): Observable<IComment> { return this.listen('comment:created'); }

  onNotification(): Observable<INotification> { return this.listen('notification'); }

  ngOnDestroy(): void {
    this.disconnect();
  }

  // Unsubscribing removes the listener, so listeners do not pile up as views open and close.
  private listen<T>(event: string): Observable<T> {
    return new Observable<T>((subscriber) => {
      const handler = (data: T) => subscriber.next(data);
      this.socket.on(event, handler);
      return () => { this.socket.off(event, handler); };
    });
  }

  private create(): Socket {
    // The API's origin; with the relative apiUrl (a single domain), the page's own.
    const socket = io(new URL(environment.apiUrl, window.location.origin).origin, {
      autoConnect: false,
      // Read at every handshake, reconnections included, so it is always the current token.
      auth: (cb) => {
        this.handshakeToken = this.storage.getAccessToken();
        cb({ token: this.handshakeToken });
      },
    });

    socket.on('connect', () => {
      this.authRetries = 0;
      this.retryDelay = RETRY_MIN_MS;
      this.rooms.forEach((projectId) => socket.emit('project:join', projectId));
    });
    // The API closes the connection when its token expires, and also when this session logs out in another
    // tab, whose sign-out reaches this tab a moment later and ends the session here: wait that moment before
    // renewing. It also refuses an expired token at the handshake. Socket.IO retries neither case on its own
    // (it does retry dropped connections).
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') this.retryTimer = setTimeout(() => this.recover(), SERVER_CLOSE_GRACE_MS);
    });
    socket.on('connect_error', (err) => { if (err.message === 'Unauthorized') this.recover(); });
    return socket;
  }

  /** Connects again with a valid token. */
  private recover(): void {
    clearTimeout(this.retryTimer);
    if (!this.wanted || this.authRetries >= MAX_AUTH_RETRIES) return;
    this.refresher.freshToken(this.handshakeToken).then(
      () => {
        this.authRetries++;
        if (this.wanted) this.socket.connect();
      },
      (err) => {
        if (err instanceof SessionExpiredError) return;   // signed out: the session is ending
        // No connection or a server failure: try again later, waiting longer each time.
        this.retryTimer = setTimeout(() => this.recover(), this.retryDelay);
        this.retryDelay = Math.min(this.retryDelay * 2, RETRY_MAX_MS);
      },
    );
  }
}
