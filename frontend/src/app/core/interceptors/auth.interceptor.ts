import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { StorageService } from '../services/storage.service';
import { TokenRefreshService } from '../services/token-refresh.service';
import { environment } from '../../../environments/environment';

// A 401 from these does not mean the access token expired: wrong credentials, or the renewal itself.
const NO_RENEWAL = ['/auth/login', '/auth/register', '/auth/verify-email', '/auth/refresh', '/auth/logout'];

const withToken = (req: HttpRequest<unknown>, token: string | null): HttpRequest<unknown> =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

/**
 * Sends the access token to the API, and nowhere else. When the API refuses it (it lasts minutes), renews it
 * and repeats the request once, so the session outlives the token; only a renewal the API refuses ends the
 * session (TokenRefreshService).
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(`${environment.apiUrl}/`)) return next(req);

  const refresher = inject(TokenRefreshService);
  const sent      = inject(StorageService).getAccessToken();
  const path      = req.url.slice(environment.apiUrl.length);

  return next(withToken(req, sent)).pipe(
    catchError((err: unknown) => {
      const expired = err instanceof HttpErrorResponse && err.status === 401 && !!sent
        && !NO_RENEWAL.some((prefix) => path.startsWith(prefix));
      if (!expired) return throwError(() => err);

      return from(refresher.freshToken(sent)).pipe(
        // Without a connection the renewal's own error says more; once signed out, the request's 401 stands.
        catchError((renewalErr: unknown) => throwError(() => (renewalErr instanceof HttpErrorResponse ? renewalErr : err))),
        // If the repeated request fails too, that error is the caller's.
        switchMap((token) => next(withToken(req, token))),
      );
    }),
  );
};
