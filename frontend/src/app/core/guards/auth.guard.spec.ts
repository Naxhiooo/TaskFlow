import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, CanActivateFn, provideRouter, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { authGuard, guestGuard } from './auth.guard';
import { StorageService } from '../services/storage.service';

describe('auth guards', () => {
  const storage = { getAccessToken: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: StorageService, useValue: storage }],
    });
  });

  const run = (guard: CanActivateFn, url = '/dashboard') =>
    TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot));
  const urlOf = (result: unknown) => TestBed.inject(Router).serializeUrl(result as UrlTree);

  it('authGuard lets a signed-in user through', () => {
    storage.getAccessToken.mockReturnValue('access-1');

    expect(run(authGuard)).toBe(true);
  });

  it('authGuard sends anyone else to sign in, and remembers where they were going', () => {
    storage.getAccessToken.mockReturnValue(null);

    expect(urlOf(run(authGuard, '/projects/1'))).toBe('/auth/login');
    expect(sessionStorage.getItem('returnUrl')).toBe('/projects/1');
  });

  it('guestGuard keeps a signed-in user away from the sign-in pages', () => {
    storage.getAccessToken.mockReturnValue('access-1');

    expect(urlOf(run(guestGuard))).toBe('/dashboard');
  });

  it('guestGuard lets anyone else through', () => {
    storage.getAccessToken.mockReturnValue(null);

    expect(run(guestGuard)).toBe(true);
  });
});
