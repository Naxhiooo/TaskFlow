import { Component, OnDestroy, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { parseApiError } from '../../../../shared/utils/api-error.utils';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

// The API sends at most one link per address every 2 minutes.
const RESEND_WAIT_MS = 2 * 60 * 1000;

@Component({
  selector: 'app-check-email',
  standalone: true,
  imports: [RouterLink, ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './check-email.component.html',
})
export class CheckEmailComponent implements OnInit, OnDestroy {
  readonly email   = signal('');
  readonly sending = signal(false);
  readonly waiting = signal(false);
  readonly notice  = signal('');
  readonly error   = signal('');
  /** Asked for only when the page was opened without an address. */
  readonly emailControl = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] });
  private waitTimer?: ReturnType<typeof setTimeout>;

  constructor(private route: ActivatedRoute, private auth: AuthService) {}

  ngOnInit(): void {
    this.email.set(this.route.snapshot.queryParams['email'] ?? '');
  }

  ngOnDestroy(): void {
    clearTimeout(this.waitTimer);
  }

  resend(): void {
    if (this.sending() || this.waiting()) return;
    if (!this.email() && this.emailControl.invalid) {
      this.emailControl.markAsTouched();
      return;
    }

    this.sending.set(true);
    this.error.set('');
    this.auth.resendVerification(this.email() || this.emailControl.value.trim()).subscribe({
      next: (res) => {
        this.sending.set(false);
        this.notice.set(res.message);
        this.waiting.set(true);
        this.waitTimer = setTimeout(() => this.waiting.set(false), RESEND_WAIT_MS);
      },
      error: (err: HttpErrorResponse) => {
        this.sending.set(false);
        this.error.set(parseApiError(err).message);
      },
    });
  }
}
