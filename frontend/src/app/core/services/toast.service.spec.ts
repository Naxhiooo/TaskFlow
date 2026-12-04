import { TestBed } from '@angular/core/testing';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  it('runs a toast\'s action once, and closes the toast', () => {
    const toasts = TestBed.inject(ToastService);
    const run = vi.fn();

    toasts.successWithAction('Tarea eliminada.', { label: 'Deshacer', run });
    const [toast] = toasts.toasts();
    toasts.runAction(toast);

    expect(run).toHaveBeenCalledTimes(1);
    expect(toasts.toasts()).toEqual([]);
  });
});
