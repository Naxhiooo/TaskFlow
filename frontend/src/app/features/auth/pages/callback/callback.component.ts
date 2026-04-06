import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { StorageService } from '../../../../core/services/storage.service';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-callback',
  standalone: true,
  template: `
    <div class="auth-wrapper">
      <div class="auth-brand">
        <span class="brand-icon">⚡</span>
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
  ) {}

  ngOnInit(): void {
    const params      = this.route.snapshot.queryParams;
    const accessToken  = params['accessToken'];
    const refreshToken = params['refreshToken'];
    const error        = params['error'];

    if (error || !accessToken || !refreshToken) {
      this.message = 'Error al iniciar sesión. Redirigiendo...';
      setTimeout(() => this.router.navigate(['/auth/login']), 2000);
      return;
    }

    this.storage.setTokens(accessToken, refreshToken);
    this.auth.fetchMe().subscribe({
      next: () => {
        const returnUrl = sessionStorage.getItem('returnUrl');
        sessionStorage.removeItem('returnUrl');
        this.router.navigateByUrl(returnUrl ?? '/dashboard');
      },
      error: () => this.router.navigate(['/dashboard']),
    });
  }
}
