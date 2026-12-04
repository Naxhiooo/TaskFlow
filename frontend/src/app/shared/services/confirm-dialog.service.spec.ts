import { TestBed } from '@angular/core/testing';
import { ConfirmDialogService } from './confirm-dialog.service';

describe('ConfirmDialogService', () => {
  let dialog: ConfirmDialogService;

  beforeEach(() => {
    dialog = TestBed.inject(ConfirmDialogService);
  });

  it('confirms only once the required text is typed exactly (spaces around do not count)', async () => {
    const answer = dialog.confirm({ title: 'Eliminar proyecto', message: '…', requireText: 'Web' });

    dialog.respond(true);
    expect(dialog.state()).not.toBeNull();

    dialog.typed.set('web');
    expect(dialog.canConfirm()).toBe(false);
    dialog.typed.set(' Web ');
    expect(dialog.canConfirm()).toBe(true);
    dialog.respond(true);

    expect(await answer).toBe(true);
    expect(dialog.state()).toBeNull();
  });

  it('can always be cancelled, and starts empty the next time', async () => {
    const first = dialog.confirm({ title: 'Eliminar', message: '…', requireText: 'Web' });
    dialog.typed.set('Web');
    dialog.respond(false);
    expect(await first).toBe(false);

    void dialog.confirm({ title: 'Eliminar', message: '…' });
    expect(dialog.typed()).toBe('');
    expect(dialog.canConfirm()).toBe(true);
  });
});
