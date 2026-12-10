import { Component, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AbstractControl, FormBuilder, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { parseApiError } from '../../../../shared/utils/api-error.utils';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

const samePasswords = (group: AbstractControl): ValidationErrors | null =>
  group.get('password')?.value === group.get('confirm')?.value ? null : { mismatch: true };

// The link from the email brings the token in the URL fragment, which the browser never sends to a server. The page
// reads it once and drops it from the address bar and the history.
@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './reset-password.component.html',
})
export class ResetPasswordComponent implements OnInit {
  readonly status  = signal<'form' | 'done' | 'invalid'>('form');
  readonly loading = signal(false);
  readonly error   = signal('');

  readonly form: FormGroup;
  private token = '';

  constructor(
    private route:  ActivatedRoute,
    private router: Router,
    private auth:   AuthService,
    fb:             FormBuilder,
  ) {
    this.form = fb.group(
      {
        password: ['', [Validators.required, Validators.minLength(8)]],
        confirm:  ['', Validators.required],
      },
      { validators: samePasswords },
    );
  }

  ngOnInit(): void {
    this.token = new URLSearchParams(this.route.snapshot.fragment ?? '').get('token') ?? '';
    if (!this.token) {
      this.status.set('invalid');
      return;
    }
    void this.router.navigate([], { relativeTo: this.route, replaceUrl: true });
  }

  fieldError(field: 'password' | 'confirm'): string {
    const control = this.form.get(field)!;
    if (!control.touched) return '';
    if (control.hasError('required')) return 'Este campo es obligatorio.';
    if (control.hasError('minlength')) return 'La contraseña debe tener al menos 8 caracteres.';
    if (field === 'confirm' && this.form.hasError('mismatch')) return 'Las contraseñas no coinciden.';
    return '';
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.loading()) return;
    this.loading.set(true);
    this.error.set('');

    this.auth.resetPassword(this.token, this.form.value.password).subscribe({
      next: () => {
        this.loading.set(false);
        this.status.set('done');
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(parseApiError(err).message);
      },
    });
  }
}
