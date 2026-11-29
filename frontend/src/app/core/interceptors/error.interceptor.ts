import { HttpContext, HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { ToastService } from '../services/toast.service';

/** Set on requests whose page shows every error itself (the sign-in forms), so no toast repeats it. */
export const INLINE_ERRORS = new HttpContextToken<boolean>(() => false);
export const inlineErrors = (): HttpContext => new HttpContext().set(INLINE_ERRORS, true);

/**
 * Failures that are not about the request itself: no connection, too many requests, a server error. This
 * interceptor reports them for every view, so a view only reports the others.
 */
export const isReportedGlobally = (err: unknown): boolean =>
  err instanceof HttpErrorResponse && (err.status === 0 || err.status === 429 || err.status >= 500);

const messageFor = (status: number): string =>
  status === 0   ? 'No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.' :
  status === 429 ? 'Demasiadas solicitudes seguidas. Espera unos minutos e inténtalo de nuevo.' :
                   'El servidor tuvo un problema. Inténtalo de nuevo en unos momentos.';

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toast = inject(ToastService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (isReportedGlobally(err) && !req.context.get(INLINE_ERRORS)) {
        toast.error(messageFor((err as HttpErrorResponse).status));
      }
      return throwError(() => err);
    }),
  );
};
