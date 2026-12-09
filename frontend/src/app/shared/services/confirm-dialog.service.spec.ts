import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { ConfirmDialogService, ConfirmOptions } from './confirm-dialog.service';
import { ConfirmDialogComponent } from '../components/confirm-dialog/confirm-dialog.component';

describe('ConfirmDialogService', () => {
  let closed: Subject<boolean | undefined>;
  const dialog = { open: vi.fn(() => ({ closed })) };
  /** How the dialog closed: true or false from its buttons, undefined from Escape or a click outside. */
  const answer = (value: boolean | undefined) => {
    closed.next(value);
    closed.complete();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    closed = new Subject();
    TestBed.configureTestingModule({ providers: [{ provide: Dialog, useValue: dialog }] });
  });

  it('asks in an alertdialog named and described by its own text, a deletion unless told otherwise', async () => {
    const confirmed = TestBed.inject(ConfirmDialogService).confirm({ title: 'Eliminar tarea', message: '¿Seguro?' });

    expect(dialog.open).toHaveBeenCalledWith(ConfirmDialogComponent, expect.objectContaining({
      role: 'alertdialog',
      ariaLabelledBy: 'confirm-dialog-title',
      ariaDescribedBy: 'confirm-dialog-message',
      data: { title: 'Eliminar tarea', message: '¿Seguro?', confirmLabel: 'Eliminar', danger: true },
    }));
    answer(true);
    expect(await confirmed).toBe(true);
  });

  it('takes Escape or a click outside as a no', async () => {
    const confirmed = TestBed.inject(ConfirmDialogService).confirm({ title: 'Salir', message: '…', danger: false });

    answer(undefined);

    expect(await confirmed).toBe(false);
  });
});

describe('ConfirmDialogComponent', () => {
  const ref = { close: vi.fn() };
  const create = (options: ConfirmOptions) => {
    TestBed.configureTestingModule({
      imports: [ConfirmDialogComponent],
      providers: [{ provide: DIALOG_DATA, useValue: options }, { provide: DialogRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => vi.clearAllMocks());

  it('confirms only once the required text is typed exactly (spaces around do not count)', () => {
    const dialog = create({ title: 'Eliminar proyecto', message: '…', confirmLabel: 'Eliminar', requireText: 'Web' }).componentInstance;

    dialog.respond(true);
    expect(ref.close).not.toHaveBeenCalled();

    dialog.typed.set('web');
    expect(dialog.canConfirm()).toBe(false);
    dialog.typed.set(' Web ');
    expect(dialog.canConfirm()).toBe(true);
    dialog.respond(true);

    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('can always be cancelled', () => {
    const dialog = create({ title: 'Eliminar', message: '…', requireText: 'Web' }).componentInstance;

    dialog.respond(false);

    expect(ref.close).toHaveBeenCalledWith(false);
  });

  it('shows its title and message under the ids that name and describe the dialog', () => {
    const element: HTMLElement = create({ title: 'Eliminar etiqueta', message: 'Se quitará de todas las tareas.', confirmLabel: 'Eliminar' }).nativeElement;

    expect(element.querySelector('#confirm-dialog-title')?.textContent).toContain('Eliminar etiqueta');
    expect(element.querySelector('#confirm-dialog-message')?.textContent).toContain('Se quitará de todas las tareas.');
  });
});
