import { Component, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { OAuthButtonsComponent } from '../../../../shared/components/oauth-buttons/oauth-buttons.component';
import { parseApiError } from '../../../../shared/utils/api-error.utils';
import { IInvitationPreview } from '../../../../shared/interfaces/auth.interface';
import { invitationFromFragment } from '../../utils/invitation-link';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, OAuthButtonsComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './register.component.html',
})
export class RegisterComponent implements OnInit {
  form: FormGroup;

  readonly loading     = signal(false);
  readonly globalError = signal('');
  readonly hasError    = signal(false);
  readonly fieldErrors = signal<Record<string, string>>({});

  /** Registering through an invitation: the account takes the invited address, and verifying it joins the project. */
  readonly invitation      = signal<IInvitationPreview | null>(null);
  readonly invitationError = signal('');
  private invitationToken: string | null = null;

  constructor(
    private fb:     FormBuilder,
    private auth:   AuthService,
    private router: Router,
    private route:  ActivatedRoute,
  ) {
    this.form = this.fb.group({
      name:     ['', [Validators.required, Validators.minLength(2)]],
      email:    ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(8)]],
    });
  }

  ngOnInit(): void {
    this.invitationToken = invitationFromFragment(this.route.snapshot.fragment);
    if (!this.invitationToken) return;

    this.auth.previewInvitation(this.invitationToken).subscribe({
      next: (invitation) => {
        if (invitation.expired) {
          this.invitationError.set('Esta invitación venció. Pide a quien te invitó que te la envíe de nuevo; mientras tanto puedes crear tu cuenta igual.');
          this.invitationToken = null;
          return;
        }
        this.invitation.set(invitation);
        this.form.patchValue({ email: invitation.email });
        this.form.get('email')!.disable();
      },
      error: () => {
        this.invitationError.set('Esta invitación ya no es válida. Puedes crear tu cuenta igual.');
        this.invitationToken = null;
      },
    });
  }

  /** Someone invited who already has an account signs in and comes back to the invitation. */
  signInInstead(): void {
    if (this.invitationToken) sessionStorage.setItem('returnUrl', `/projects/join?token=${encodeURIComponent(this.invitationToken)}`);
    this.router.navigate(['/auth/login']);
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

    // getRawValue: the invited address stays in the form even while its field is locked.
    const value = this.form.getRawValue();
    this.auth.register({ ...value, ...(this.invitationToken && { invitationToken: this.invitationToken }) }).subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigate(['/auth/check-email'], {
          queryParams: { email: value.email },
        });
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        // An address that already has an account is not an error: the API answers as for a new one, and emails its
        // owner how to sign in.
        const { message, fieldErrors } = parseApiError(err);
        this.globalError.set(message);
        this.fieldErrors.set(fieldErrors);

        this.hasError.set(true);
        setTimeout(() => this.hasError.set(false), 600);
      },
    });
  }
}
