import { Component, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-verify-email',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './verify-email.component.html',
})
export class VerifyEmailComponent implements OnInit {
  readonly status  = signal<'loading' | 'success' | 'error'>('loading');
  readonly message = signal('');

  constructor(
    private route:  ActivatedRoute,
    private router: Router,
    private auth:   AuthService,
  ) {}

  ngOnInit(): void {
    const token = this.route.snapshot.queryParams['token'];

    if (!token) {
      this.status.set('error');
      this.message.set('El enlace de verificación no es válido.');
      return;
    }

    this.auth.verifyEmail(token).subscribe({
      next: () => {
        this.status.set('success');
        setTimeout(() => this.router.navigate(['/dashboard']), 2000);
      },
      error: (err) => {
        this.status.set('error');
        this.message.set(err.error?.message ?? 'El enlace no es válido o ha expirado.');
      },
    });
  }
}
