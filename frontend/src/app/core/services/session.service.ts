import { Injectable, inject } from '@angular/core';
import { Location } from '@angular/common';
import { Subscription, skip } from 'rxjs';
import { SocketService } from './socket.service';
import { NotificationService } from './notification.service';
import { StorageService } from './storage.service';
import { TokenRefreshService } from './token-refresh.service';

/** Why a session ends: the user logged out or deleted the account, it could not be renewed, or another tab logged out. */
export type SessionEnd = 'logout' | 'deleted' | 'expired' | 'elsewhere';

/**
 * What the signed-in user has open besides HTTP requests: the socket and the notifications. The session
 * starts when the user signs in (password, email link, Google or GitHub) or opens the app signed in, and
 * ends when they log out, when it cannot be renewed, or when another tab logs out.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly socket        = inject(SocketService);
  private readonly notifications = inject(NotificationService);
  private readonly storage       = inject(StorageService);
  private readonly location      = inject(Location);

  private running: Subscription | null = null;
  private ending = false;

  constructor() {
    inject(TokenRefreshService).expired.subscribe(() => this.end('expired'));

    // The tabs share the tokens: follow a logout, or a sign-in, made in another tab.
    window.addEventListener('storage', (event) => {
      if (!this.storage.isTokenChange(event)) return;
      const signedIn = !!this.storage.getAccessToken();
      if (!signedIn && this.running) this.end('elsewhere');
      else if (signedIn && !this.running) window.location.reload();   // the guards take it into the app
    });
  }

  start(): void {
    if (this.running) return;
    this.running = new Subscription();
    this.running.add(this.socket.onNotification().subscribe((n) => this.notifications.addFromSocket(n)));
    // Back after a disconnection: fetch what arrived meanwhile.
    this.running.add(this.socket.onConnect().pipe(skip(1)).subscribe(() => this.loadNotifications()));
    this.socket.connect();
    this.loadNotifications();
  }

  end(reason: SessionEnd): void {
    if (this.ending) return;
    this.ending = true;
    this.running?.unsubscribe();
    this.running = null;
    this.socket.disconnect();
    if (reason !== 'elsewhere') this.storage.clearTokens();
    // After signing in again, go back to the page that was open. The browser's URL, not the router's: when
    // the session expires while the app starts, the first navigation may not have finished yet.
    if (reason === 'expired') sessionStorage.setItem('returnUrl', this.location.path() || '/dashboard');

    // A full load leaves nothing of this user in memory (notifications, projects, tasks) for whoever
    // signs in next in this tab.
    // The login page says why when it was not the user's own logout: the session expired, or the account is gone.
    const page = reason === 'expired' || reason === 'deleted' ? `/auth/login?reason=${reason}` : '/auth/login';
    window.location.assign(this.location.prepareExternalUrl(page));
  }

  private loadNotifications(): void {
    this.notifications.load().subscribe({ error: () => undefined });
  }
}
