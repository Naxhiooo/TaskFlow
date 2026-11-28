import { Component, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { parseApiError } from '../../../../shared/utils/api-error.utils';

// Activating an account takes the link from the email and the password chosen at registration: the link
// alone only proves access to the inbox, not that this person chose the account's password.
@Component({
  selector: 'app-verify-email',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './verify-email.component.html',
})
export class VerifyEmailComponent implements OnInit {
  readonly status  = signal<'form' | 'success' | 'invalid'>('form');
  readonly loading = signal(false);
  readonly error   = signal('');

  readonly form: FormGroup;
  private token = '';

  constructor(
    private route: ActivatedRoute,
    private auth:  AuthService,
    fb:            FormBuilder,
  ) {
    this.form = fb.group({ password: ['', Validators.required] });
  }

  ngOnInit(): void {
    this.token = this.route.snapshot.queryParams['token'] ?? '';
    if (!this.token) this.status.set('invalid');
  }

  submit(): void {
    if (this.form.invalid || this.loading()) return;
    this.loading.set(true);
    this.error.set('');

    // On success the auth service stores the session and goes to the dashboard.
    this.auth.verifyEmail(this.token, this.form.value.password).subscribe({
      next: () => {
        this.loading.set(false);
        this.status.set('success');
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(parseApiError(err).message);
      },
    });
  }
}
