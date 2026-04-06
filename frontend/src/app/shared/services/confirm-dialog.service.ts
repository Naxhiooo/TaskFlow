import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title:         string;
  message:       string;
  confirmLabel?: string;
  danger?:       boolean;
}

interface ConfirmState extends ConfirmOptions {
  resolve: (v: boolean) => void;
}

@Injectable({ providedIn: 'root' })
export class ConfirmDialogService {
  readonly state = signal<ConfirmState | null>(null);

  confirm(options: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      this.state.set({
        confirmLabel: 'Eliminar',
        danger:       true,
        ...options,
        resolve,
      });
    });
  }

  respond(value: boolean): void {
    this.state()?.resolve(value);
    this.state.set(null);
  }
}
