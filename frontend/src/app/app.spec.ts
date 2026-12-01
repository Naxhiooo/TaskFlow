import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { App } from './app';
import { AuthService } from './features/auth/services/auth.service';
import { SessionService } from './core/services/session.service';
import { ThemeService } from './core/services/theme.service';

describe('App', () => {
  const auth    = { isAuthenticated: vi.fn(), fetchMe: vi.fn(() => of(undefined)) };
  const session = { start: vi.fn() };
  const theme   = { init: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: SessionService, useValue: session },
        { provide: ThemeService, useValue: theme },
      ],
    });
  });

  it('resumes the session when the app opens signed in', () => {
    auth.isAuthenticated.mockReturnValue(true);

    TestBed.createComponent(App).detectChanges();

    expect(theme.init).toHaveBeenCalled();
    expect(auth.fetchMe).toHaveBeenCalled();
    expect(session.start).toHaveBeenCalled();
  });

  it('starts no session when nobody is signed in', () => {
    auth.isAuthenticated.mockReturnValue(false);

    TestBed.createComponent(App).detectChanges();

    expect(auth.fetchMe).not.toHaveBeenCalled();
    expect(session.start).not.toHaveBeenCalled();
  });
});
