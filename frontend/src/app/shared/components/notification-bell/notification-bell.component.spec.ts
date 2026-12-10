import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { NotificationBellComponent } from './notification-bell.component';
import { NotificationService } from '../../../core/services/notification.service';
import { ProjectService } from '../../../features/projects/services/project.service';
import { ToastService } from '../../../core/services/toast.service';
import { INotification } from '../../interfaces/notification.interface';

const notification = (fields: Partial<INotification> = {}): INotification => ({
  id: 'n1', userId: 'u1', type: 'task.assigned', title: 'Te asignaron una tarea', body: 'Ana te asignó "Login"',
  read: false, projectId: 'p1', taskId: 't1', metadata: null, createdAt: '2026-12-01T10:00:00.000Z',
  projectName: 'Web', ...fields,
});

describe('NotificationBellComponent', () => {
  const router = { navigate: vi.fn() };
  const notifService = {
    markRead: vi.fn(() => of(null)),
    notifications: signal<INotification[]>([]),
    unreadCount: () => 1,
    hasMore: () => false,
    loadingMore: () => false,
    loaded: signal(true),
  };

  const create = () => {
    TestBed.configureTestingModule({
      imports: [NotificationBellComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: NotificationService, useValue: notifService },
        { provide: ProjectService, useValue: {} },
        { provide: ToastService, useValue: {} },
      ],
    });
    return TestBed.createComponent(NotificationBellComponent);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    notifService.loaded.set(true);
  });

  it('opens the task on its project\'s page, and marks the notification read', () => {
    create().componentInstance.onNotifClick(notification());

    expect(router.navigate).toHaveBeenCalledWith(['/projects', 'p1'], { queryParams: { task: 't1' } });
    expect(notifService.markRead).toHaveBeenCalledWith('n1');
  });

  it('opens the project when the notification is not about a task', () => {
    create().componentInstance.onNotifClick(notification({ type: 'member.joined', taskId: null, read: true }));

    expect(router.navigate).toHaveBeenCalledWith(['/projects', 'p1'], {});
    expect(notifService.markRead).not.toHaveBeenCalled();
  });

  it('only marks as read a notification of a project the user is no longer a member of', () => {
    create().componentInstance.onNotifClick(notification({ projectName: null }));

    expect(router.navigate).not.toHaveBeenCalled();
    expect(notifService.markRead).toHaveBeenCalledWith('n1');
  });

  it('leaves invitations to their own buttons', () => {
    create().componentInstance.onNotifClick(notification({ type: 'project.invited', taskId: null }));

    expect(router.navigate).not.toHaveBeenCalled();
    expect(notifService.markRead).not.toHaveBeenCalled();
  });

  it('shows each notification\'s project and how long ago it arrived', () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    notifService.notifications.set([notification({ createdAt: fiveMinutesAgo }), notification({ id: 'n2', projectName: null })]);
    const fixture = create();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();

    const [first, second] = [...fixture.nativeElement.querySelectorAll('.notif-meta')] as HTMLElement[];
    expect(first.querySelector('.notif-project')?.textContent).toBe('Web');
    expect(first.querySelector('time')?.textContent).toBe('hace 5 min');
    expect(second.querySelector('.notif-project')).toBeNull();
    expect(second.querySelector('time')).not.toBeNull();
  });

  it('shows a skeleton until the first page arrives, not «Sin notificaciones»', () => {
    notifService.notifications.set([]);
    notifService.loaded.set(false);
    const fixture = create();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();

    const dropdown = fixture.nativeElement.querySelector('.notif-dropdown') as HTMLElement;
    expect(dropdown.querySelector('[role="status"]')?.textContent).toBe('Cargando notificaciones…');
    expect(dropdown.querySelector('.skeleton')).not.toBeNull();
    expect(dropdown.textContent).not.toContain('Sin notificaciones');

    notifService.loaded.set(true);
    fixture.detectChanges();
    expect(dropdown.querySelector('.skeleton')).toBeNull();
    expect(dropdown.textContent).toContain('Sin notificaciones');
  });
});
