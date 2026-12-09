import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthService } from './features/auth/services/auth.service';
import { SessionService } from './core/services/session.service';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<router-outlet />`,
})
export class App implements OnInit {
  constructor(
    private auth:    AuthService,
    private session: SessionService,
    private theme:   ThemeService,
  ) {}

  // Opening the app already signed in resumes the session; signing in starts it (AuthService, OAuth callback).
  ngOnInit(): void {
    this.theme.init();
    if (this.auth.isAuthenticated()) {
      this.auth.fetchMe().subscribe({ error: () => undefined });
      this.session.start();
    }
  }
}
