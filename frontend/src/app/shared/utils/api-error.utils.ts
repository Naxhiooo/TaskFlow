import { HttpErrorResponse } from '@angular/common/http';

export interface ParsedApiError {
  message: string;
  fieldErrors: Record<string, string>;
}

const HTTP_MESSAGES: Record<number, string> = {
  0:   'Sin conexión — verifica tu internet.',
  401: 'Credenciales incorrectas.',
  403: 'No tienes permiso para realizar esta acción.',
  404: 'El recurso solicitado no existe.',
  409: 'Ya existe un registro con esos datos.',
  422: 'Los datos enviados no son válidos.',
  429: 'Demasiados intentos. Espera unos minutos.',
  500: 'Error interno del servidor. Intenta más tarde.',
};

export const parseApiError = (err: HttpErrorResponse): ParsedApiError => {
  const serverMessage: string = err.error?.message ?? '';
  const serverFieldErrors: Record<string, string[]> = err.error?.errors ?? {};

  const message =
    serverMessage ||
    HTTP_MESSAGES[err.status] ||
    'Ocurrió un error inesperado.';

  const fieldErrors = Object.entries(serverFieldErrors).reduce<Record<string, string>>(
    (acc, [field, msgs]) => {
      acc[field] = msgs[0] ?? '';
      return acc;
    },
    {}
  );

  return { message, fieldErrors };
};
