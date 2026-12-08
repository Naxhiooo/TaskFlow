import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { ProfileComponent } from './profile.component';
import { AuthService } from '../../../auth/services/auth.service';
import { ProfileService } from '../../services/profile.service';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { SessionService } from '../../../../core/services/session.service';
import { NotificationSettingsComponent } from '../../components/notification-settings/notification-settings.component';
import { IUser } from '../../../../shared/interfaces/user.interface';

describe('ProfileComponent: deleting the account', () => {
  const currentUser = signal<IUser | null>(null);
  const profile = { deleteAccount: vi.fn() };
  const confirm = { confirm: vi.fn() };
  const session = { end: vi.fn() };
  let fixture: ComponentFixture<ProfileComponent>;

  const create = (hasPassword: boolean) => {
    currentUser.set({ id: 'u1', name: 'Ana', email: 'ana@test.dev', avatarUrl: null, hasPassword } as unknown as IUser);
    TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [
        { provide: AuthService, useValue: { currentUser } },
        { provide: ProfileService, useValue: profile },
        { provide: ConfirmDialogService, useValue: confirm },
        { provide: SessionService, useValue: session },
      ],
    });
    // The notification settings load on their own: not part of this.
    TestBed.overrideComponent(ProfileComponent, {
      remove: { imports: [NotificationSettingsComponent] },
      add:    { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    fixture = TestBed.createComponent(ProfileComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  };
  const field = () => fixture.nativeElement.querySelector('#delete-confirmation') as HTMLInputElement;
  const button = () => [...fixture.nativeElement.querySelectorAll('button')]
    .find((b: HTMLButtonElement) => b.textContent?.includes('Eliminar mi cuenta')) as HTMLButtonElement;
  const type = (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    confirm.confirm.mockResolvedValue(true);
    profile.deleteAccount.mockReturnValue(of({ success: true, data: null }));
  });

  it('asks an account with a password for it, and deletes only after a last yes', async () => {
    const page = create(true);
    expect(field().type).toBe('password');
    expect(button().disabled).toBe(true);

    type(' mi clave ');
    expect(button().disabled).toBe(false);
    await page.deleteAccount();

    expect(confirm.confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Eliminar mi cuenta' }));
    expect(profile.deleteAccount).toHaveBeenCalledWith({ password: ' mi clave ' });
    expect(session.end).toHaveBeenCalledWith('deleted');
  });

  it('asks an account without a password (Google, GitHub) for its address', async () => {
    const page = create(false);
    expect(field().type).toBe('email');

    type('  ana@test.dev ');
    await page.deleteAccount();

    expect(profile.deleteAccount).toHaveBeenCalledWith({ email: 'ana@test.dev' });
  });

  it('changes nothing after a no', async () => {
    const page = create(true);
    type('mi clave');
    confirm.confirm.mockResolvedValue(false);

    await page.deleteAccount();

    expect(profile.deleteAccount).not.toHaveBeenCalled();
    expect(session.end).not.toHaveBeenCalled();
  });

  it('says why it could not, such as the projects the user still owns, and stays', async () => {
    const page = create(true);
    type('mi clave');
    const message = 'Eres dueño de «Web»: transfiere ese proyecto a otro miembro o elimínalo antes de borrar tu cuenta.';
    profile.deleteAccount.mockReturnValue(throwError(() => ({ status: 409, error: { success: false, message } })));

    await page.deleteAccount();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(session.end).not.toHaveBeenCalled();
    expect(button().disabled).toBe(false);
  });
});
