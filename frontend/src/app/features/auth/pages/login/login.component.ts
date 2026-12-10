import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { OAuthButtonsComponent } from '../../../../shared/components/oauth-buttons/oauth-buttons.component';
import { parseApiError } from '../../../../shared/utils/api-error.utils';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, OAuthButtonsComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './login.component.html',
})
export class LoginComponent {
  form: FormGroup;

  readonly loading     = signal(false);
  readonly globalError = signal('');
  readonly hasError    = signal(false);
  readonly unverified  = signal(false);
  /** Sent here because the session could not be renewed. */
  readonly expired: boolean;
  /** Sent here right after deleting the account. */
  readonly deleted: boolean;

  constructor(private fb: FormBuilder, private auth: AuthService, route: ActivatedRoute) {
    const reason = route.snapshot.queryParamMap.get('reason');
    this.expired = reason === 'expired';
    this.deleted = reason === 'deleted';
    this.form = this.fb.group({
      email:    ['', [Validators.required, Validators.email]],
      password: ['', Validators.required],
    });
  }

  fieldError(field: string): string {
    const control = this.form.get(field);
    if (!control || !control.invalid || !control.touched) return '';
    if (control.hasError('required')) return 'Este campo es obligatorio.';
    if (control.hasError('email'))    return 'Ingresa un correo válido.';
    return '';
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    this.loading.set(true);
    this.globalError.set('');
    this.hasError.set(false);

    this.auth.login(this.form.value).subscribe({
      next: () => this.loading.set(false),
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        this.globalError.set(parseApiError(err).message);
        this.hasError.set(true);
        setTimeout(() => this.hasError.set(false), 600);
        if (err.status === 403) this.unverified.set(true);
      },
    });
  }
}
