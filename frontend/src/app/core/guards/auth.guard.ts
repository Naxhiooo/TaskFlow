import { inject } from '@angular/core';
import { CanActivateFn, Router, RouterStateSnapshot } from '@angular/router';
import { StorageService } from '../services/storage.service';

export const authGuard: CanActivateFn = (_route, state: RouterStateSnapshot) => {
  const storage = inject(StorageService);
  const router  = inject(Router);

  if (storage.getAccessToken()) return true;

  sessionStorage.setItem('returnUrl', state.url);
  return router.createUrlTree(['/auth/login']);
};

export const guestGuard: CanActivateFn = () => {
  const storage = inject(StorageService);
  const router  = inject(Router);

  if (!storage.getAccessToken()) return true;

  return router.createUrlTree(['/dashboard']);
};
