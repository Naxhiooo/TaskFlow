import { Injectable } from '@angular/core';

const KEYS = {
  ACCESS_TOKEN:  'tf_access_token',
  REFRESH_TOKEN: 'tf_refresh_token',
} as const;

@Injectable({ providedIn: 'root' })
export class StorageService {
  getAccessToken(): string | null  { return localStorage.getItem(KEYS.ACCESS_TOKEN); }
  getRefreshToken(): string | null { return localStorage.getItem(KEYS.REFRESH_TOKEN); }

  setTokens(access: string, refresh: string): void {
    localStorage.setItem(KEYS.ACCESS_TOKEN, access);
    localStorage.setItem(KEYS.REFRESH_TOKEN, refresh);
  }

  clearTokens(): void {
    localStorage.removeItem(KEYS.ACCESS_TOKEN);
    localStorage.removeItem(KEYS.REFRESH_TOKEN);
  }

  /** Another tab changed the session tokens (a null key means it cleared the whole storage). */
  isTokenChange(event: StorageEvent): boolean {
    return event.storageArea === localStorage && (event.key === null || event.key === KEYS.ACCESS_TOKEN);
  }
}
