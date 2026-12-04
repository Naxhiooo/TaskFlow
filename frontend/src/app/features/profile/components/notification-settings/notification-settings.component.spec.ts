import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { NotificationSettingsComponent } from './notification-settings.component';
import { ProfileService } from '../../services/profile.service';
import { ProjectService } from '../../../projects/services/project.service';
import { INotificationPreferences } from '../../../../shared/interfaces/notification.interface';

const saved: INotificationPreferences = {
  types: [
    { type: 'task.assigned', inApp: true, email: null },
    { type: 'task.due',      inApp: true, email: true },
  ],
  mutedProjectIds: ['p2'],
};

describe('NotificationSettingsComponent', () => {
  const profile = {
    getNotificationPreferences: vi.fn(() => of({ data: saved })),
    saveNotificationPreferences: vi.fn((prefs: INotificationPreferences) => of({ data: prefs })),
  };
  const projects = signal([{ id: 'p1', name: 'Web' }, { id: 'p2', name: 'Móvil' }]);

  const create = () => {
    TestBed.configureTestingModule({
      imports: [NotificationSettingsComponent],
      providers: [
        { provide: ProfileService, useValue: profile },
        { provide: ProjectService, useValue: { projects, loadAll: vi.fn(() => of(undefined)) } },
      ],
    });
    const fixture = TestBed.createComponent(NotificationSettingsComponent);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => vi.clearAllMocks());

  it('offers the daily email only for the reminders, and shows the muted projects', () => {
    const page: HTMLElement = create().nativeElement;

    expect(page.textContent).toContain('Recordatorios de vencimiento');
    expect(page.querySelectorAll('.notif-setting-channels')[0].textContent).not.toContain('Correo diario');
    expect(page.querySelectorAll('.notif-setting-channels')[1].textContent).toContain('Correo diario');
    const muted = [...page.querySelectorAll<HTMLInputElement>('.notif-settings-projects input')].map((i) => i.checked);
    expect(muted).toEqual([false, true]);
  });

  it('saves every setting at once, as changed', () => {
    const settings = create().componentInstance;

    settings.setChannel('task.due', 'email', false);
    settings.setMuted('p1', true);
    settings.setMuted('p2', false);
    settings.save();

    expect(profile.saveNotificationPreferences).toHaveBeenCalledWith({
      types: [
        { type: 'task.assigned', inApp: true, email: null },
        { type: 'task.due',      inApp: true, email: false },
      ],
      mutedProjectIds: ['p1'],
    });
    expect(settings.message()).toEqual({ text: 'Preferencias guardadas.', ok: true });
  });

  it('says so when they could not be saved, and keeps what was chosen', () => {
    profile.saveNotificationPreferences.mockReturnValueOnce(throwError(() => new Error('500')));
    const settings = create().componentInstance;

    settings.setChannel('task.assigned', 'inApp', false);
    settings.save();

    expect(settings.message()?.ok).toBe(false);
    expect(settings.preferences()?.types[0].inApp).toBe(false);
  });
});
