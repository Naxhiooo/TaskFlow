import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { ConfirmOptions } from '../../services/confirm-dialog.service';

/** What ConfirmDialogService.confirm() shows. */
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './confirm-dialog.component.html',
})
export class ConfirmDialogComponent {
  readonly options = inject<ConfirmOptions>(DIALOG_DATA);
  private readonly ref = inject<DialogRef<boolean>>(DialogRef);
  /** What the user has typed, when the dialog asks for text. */
  readonly typed = signal('');

  /** Whether it can be confirmed: always, unless it asks for text that has not been typed exactly. */
  canConfirm(): boolean {
    const required = this.options.requireText;
    return required === undefined || this.typed().trim() === required.trim();
  }

  respond(value: boolean): void {
    if (value && !this.canConfirm()) return;
    this.ref.close(value);
  }
}
