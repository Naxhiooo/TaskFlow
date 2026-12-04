import { Injectable, signal } from '@angular/core';

export type ToastType = 'success' | 'error' | 'info';

/** A button in the toast, such as "Deshacer": it runs once and closes the toast. */
export interface IToastAction {
  label: string;
  run:   () => void;
}

export interface IToast {
  id: number;
  message: string;
  type: ToastType;
  action?: IToastAction;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<IToast[]>([]);

  private nextId = 0;

  show(message: string, type: ToastType = 'success', duration = 3500, action?: IToastAction): void {
    // Several requests failing for the same reason (no connection, say) show one toast.
    if (!action && this.toasts().some((t) => t.message === message && t.type === type)) return;
    const id = ++this.nextId;
    this.toasts.update((list) => [...list, { id, message, type, ...(action && { action }) }]);
    setTimeout(() => this.dismiss(id), duration);
  }

  success(message: string): void { this.show(message, 'success'); }
  error(message: string):   void { this.show(message, 'error', 5000); }
  info(message: string):    void { this.show(message, 'info'); }

  /** A success with a button to take it back ("Deshacer"), shown a little longer. */
  successWithAction(message: string, action: IToastAction): void { this.show(message, 'success', 8000, action); }

  runAction(toast: IToast): void {
    this.dismiss(toast.id);
    toast.action?.run();
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}
