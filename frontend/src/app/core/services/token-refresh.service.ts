import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Subject, firstValueFrom } from 'rxjs';
import { StorageService } from './storage.service';
import { IApiResponse } from '../../shared/interfaces/api-response.interface';
import { IAuthTokens } from '../../shared/interfaces/auth.interface';
import { environment } from '../../../environments/environment';

/** The session cannot be renewed (or ended meanwhile): the user has to sign in again. */
export class SessionExpiredError extends Error {
  constructor() { super('Session expired'); }
}

/** No connection, too many requests or a server failure: the session may still be valid. */
const isTransient = (err: unknown): boolean =>
  !(err instanceof HttpErrorResponse) || err.status === 0 || err.status === 429 || err.status >= 500;

/**
 * Renews the access token, which lasts minutes, with the refresh token. The API accepts each refresh token
 * once, so the requests and the socket refused with the same token share one renewal, and so do the tabs:
 * they renew under a lock and reuse the pair another tab already stored.
 */
@Injectable({ providedIn: 'root' })
export class TokenRefreshService {
  /** Emits when the API refuses the renewal: the session is over. */
  readonly expired = new Subject<void>();

  private readonly storage = inject(StorageService);
  // Straight to the API: the renewal must not go through the interceptors, which call this service.
  private readonly http = new HttpClient(inject(HttpBackend));
  private pending: Promise<string> | null = null;

  /** A token to use instead of `rejected`, the one the API refused. */
  freshToken(rejected: string | null): Promise<string> {
    const current = this.storage.getAccessToken();
    if (!current) return Promise.reject(new SessionExpiredError());   // signed out meanwhile
    if (current !== rejected) return Promise.resolve(current);       // renewed meanwhile
    this.pending ??= this.withLock(() => this.renew(current)).finally(() => { this.pending = null; });
    return this.pending;
  }

  private async renew(rejected: string): Promise<string> {
    // Another tab may have renewed, or signed out, while this one waited for the lock.
    const current = this.storage.getAccessToken();
    if (!current) throw new SessionExpiredError();
    if (current !== rejected) return current;

    const refreshToken = this.storage.getRefreshToken();
    if (!refreshToken) return this.fail();

    try {
      const res = await firstValueFrom(
        this.http.post<IApiResponse<IAuthTokens>>(`${environment.apiUrl}/auth/refresh`, { refreshToken }),
      );
      const tokens = res.data!;
      this.storage.setTokens(tokens.accessToken, tokens.refreshToken);
      return tokens.accessToken;
    } catch (err) {
      if (isTransient(err)) throw err;
      // A tab that cannot take the lock may have used the refresh token first: use the pair it stored.
      const now = this.storage.getAccessToken();
      return now && now !== rejected ? now : this.fail();
    }
  }

  private fail(): never {
    this.expired.next();
    throw new SessionExpiredError();
  }

  private async withLock<T>(task: () => Promise<T>): Promise<T> {
    return 'locks' in navigator ? await navigator.locks.request('tf-token-refresh', task) : task();
  }
}
