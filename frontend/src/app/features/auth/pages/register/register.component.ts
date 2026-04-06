import { Component, signal } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { OAuthButtonsComponent } from '../../../../shared/components/oauth-buttons/oauth-buttons.component';
import { parseApiError } from '../../../../shared/utils/api-error.utils';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, OAuthButtonsComponent],
  templateUrl: './register.component.html',
})
export class RegisterComponent {
  form: FormGroup;

  readonly loading     = signal(false);
  readonly globalError = signal('');
  readonly hasError    = signal(false);
  readonly fieldErrors = signal<Record<string, string>>({});

  constructor(private fb: FormBuilder, private auth: AuthService, private router: Router) {
    this.form = this.fb.group({
      name:     ['', [Validators.required, Validators.minLength(2)]],
      email:    ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(8)]],
    });
  }

  fieldError(field: string): string {
    if (this.fieldErrors()[field]) return this.fieldErrors()[field];
    const control = this.form.get(field);
    if (!control || !control.invalid || !control.touched) return '';
    if (control.hasError('required'))  return 'Este campo es obligatorio.';
    if (control.hasError('email'))     return 'Ingresa un correo válido.';
    if (control.hasError('minlength')) {
      const min = control.errors?.['minlength'].requiredLength;
      return `Mínimo ${min} caracteres.`;
    }
    return '';
  }

  submit(): void {
    this.form.markAllAsTouched();
    this.fieldErrors.set({});
    if (this.form.invalid) return;

    this.loading.set(true);
    this.globalError.set('');
    this.hasError.set(false);

    this.auth.register(this.form.value).subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigate(['/auth/check-email'], {
          queryParams: { email: this.form.value.email },
        });
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        const { message, fieldErrors } = parseApiError(err);

        if (err.status === 409) {
          this.fieldErrors.set({ email: 'Este correo ya está registrado.' });
        } else {
          this.globalError.set(message);
          this.fieldErrors.set(fieldErrors);
        }

        this.hasError.set(true);
        setTimeout(() => this.hasError.set(false), 600);
      },
    });
  }
}
