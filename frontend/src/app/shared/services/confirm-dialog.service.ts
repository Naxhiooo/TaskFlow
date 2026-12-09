import { Injectable, inject } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialogComponent } from '../components/confirm-dialog/confirm-dialog.component';

export interface ConfirmOptions {
  title:         string;
  message:       string;
  confirmLabel?: string;
  danger?:       boolean;
  /** Text the user must type to confirm (a project's name, say): the button stays off until it matches. */
  requireText?:  string;
}

@Injectable({ providedIn: 'root' })
export class ConfirmDialogService {
  private readonly dialog = inject(Dialog);

  /**
   * Asks in a CDK dialog, above any other (the task's, say): an alertdialog, since it interrupts. The focus goes to
   * its first control and comes back where it was. True only when confirmed: Escape and a click outside cancel.
   */
  confirm(options: ConfirmOptions): Promise<boolean> {
    const ref = this.dialog.open<boolean, ConfirmOptions>(ConfirmDialogComponent, {
      data:            { confirmLabel: 'Eliminar', danger: true, ...options },
      role:            'alertdialog',
      ariaLabelledBy:  'confirm-dialog-title',
      ariaDescribedBy: 'confirm-dialog-message',
      panelClass:      ['tf-dialog-panel', 'tf-dialog-panel--small'],
      backdropClass:   'tf-dialog-backdrop',
    });
    return firstValueFrom(ref.closed).then((answer) => answer === true);
  }
}
