import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title:         string;
  message:       string;
  confirmLabel?: string;
  danger?:       boolean;
  /** Text the user must type to confirm (a project's name, say): the button stays off until it matches. */
  requireText?:  string;
}

interface ConfirmState extends ConfirmOptions {
  resolve: (v: boolean) => void;
}

@Injectable({ providedIn: 'root' })
export class ConfirmDialogService {
  readonly state = signal<ConfirmState | null>(null);
  /** What the user has typed, when the dialog asks for text. */
  readonly typed = signal('');

  confirm(options: ConfirmOptions): Promise<boolean> {
    this.typed.set('');
    return new Promise((resolve) => {
      this.state.set({
        confirmLabel: 'Eliminar',
        danger:       true,
        ...options,
        resolve,
      });
    });
  }

  /** Whether the dialog can be confirmed: always, unless it asks for text that has not been typed exactly. */
  canConfirm(): boolean {
    const required = this.state()?.requireText;
    return required === undefined || this.typed().trim() === required.trim();
  }

  respond(value: boolean): void {
    if (value && !this.canConfirm()) return;
    this.state()?.resolve(value);
    this.state.set(null);
  }
}
