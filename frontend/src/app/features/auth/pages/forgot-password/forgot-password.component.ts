import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { parseApiError } from '../../../../shared/utils/api-error.utils';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './forgot-password.component.html',
})
export class ForgotPasswordComponent {
  readonly loading = signal(false);
  readonly error   = signal('');
  /** The API's answer, the same whether or not the address has an account. */
  readonly sent    = signal('');

  readonly form: FormGroup;

  constructor(fb: FormBuilder, private auth: AuthService) {
    this.form = fb.group({ email: ['', [Validators.required, Validators.email]] });
  }

  get emailInvalid(): boolean {
    const control = this.form.get('email')!;
    return control.invalid && control.touched;
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.loading()) return;
    this.loading.set(true);
    this.error.set('');

    this.auth.forgotPassword(String(this.form.value.email).trim()).subscribe({
      next: (res) => {
        this.loading.set(false);
        this.sent.set(res.message);
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(parseApiError(err).message);
      },
    });
  }
}
