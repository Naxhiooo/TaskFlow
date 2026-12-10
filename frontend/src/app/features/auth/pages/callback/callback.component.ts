import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { StorageService } from '../../../../core/services/storage.service';
import { SessionService } from '../../../../core/services/session.service';
import { AuthService } from '../../services/auth.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

const ERROR_MESSAGES: Record<string, string> = {
  unverified_email: 'Tu cuenta de Google o GitHub no tiene un correo verificado. Verifícalo allí y vuelve a intentarlo.',
  rate_limited:     'Demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.',
  oauth_unavailable: 'Ese método de inicio de sesión no está disponible.',
};

@Component({
  selector: 'app-callback',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="auth-wrapper">
      <div class="auth-brand">
        <app-icon class="brand-icon" name="zap" />
        <span class="brand-name">TaskFlow</span>
      </div>
      <p style="color: var(--color-text-muted)">{{ message }}</p>
    </div>
  `,
})
export class CallbackComponent implements OnInit {
  message = 'Iniciando sesión...';

  constructor(
    private route:   ActivatedRoute,
    private router:  Router,
    private storage: StorageService,
    private auth:    AuthService,
    private session: SessionService,
  ) {}

  async ngOnInit(): Promise<void> {
    const params       = new URLSearchParams(this.route.snapshot.fragment ?? '');
    const accessToken  = params.get('accessToken');
    const refreshToken = params.get('refreshToken');
    const error        = params.get('error');

    // The API sends the tokens in the URL fragment. Drop it through the router, not only from the address
    // bar, so no later navigation (even a failed one) can bring it back; every way out of this page also
    // uses replaceUrl, so no history entry keeps the tokens.
    await this.router.navigate([], { relativeTo: this.route, replaceUrl: true });

    if (error || !accessToken || !refreshToken) {
      this.message = ERROR_MESSAGES[error ?? ''] ?? 'Error al iniciar sesión. Redirigiendo...';
      setTimeout(() => this.router.navigate(['/auth/login'], { replaceUrl: true }), error === 'unverified_email' ? 5000 : 2000);
      return;
    }

    // Swap the refresh token that travelled in the URL for a new one: the old one stops working, so a
    // copy left in the browser's history is useless. If the swap fails, the session still starts.
    this.storage.setTokens(accessToken, refreshToken);
    this.auth.refreshTokens(refreshToken).subscribe({
      next: (tokens) => {
        this.storage.setTokens(tokens.accessToken, tokens.refreshToken);
        this.enterApp();
      },
      error: () => this.enterApp(),
    });
  }

  private enterApp(): void {
    this.session.start();
    this.auth.fetchMe().subscribe({
      next: () => {
        const returnUrl = sessionStorage.getItem('returnUrl');
        sessionStorage.removeItem('returnUrl');
        this.router.navigateByUrl(returnUrl ?? '/dashboard', { replaceUrl: true });
      },
      error: () => this.router.navigate(['/dashboard'], { replaceUrl: true }),
    });
  }
}
