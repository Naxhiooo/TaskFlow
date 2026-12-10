import { Component, signal, HostListener, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ToastService } from '../../../core/services/toast.service';
import { isReportedGlobally } from '../../../core/interceptors/error.interceptor';
import { ProjectService } from '../../../features/projects/services/project.service';
import { NotificationService } from '../../../core/services/notification.service';
import { INotification } from '../../interfaces/notification.interface';
import { DateFormatPipe } from '../../pipes/date-format.pipe';
import { IconComponent, IconName } from '../icon/icon.component';

@Component({
  selector: 'app-notification-bell',
  standalone: true,
  imports: [DateFormatPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './notification-bell.component.html',
})
export class NotificationBellComponent {
  readonly open       = signal(false);
  readonly processing = signal<string | null>(null);

  constructor(
    public  notifService:   NotificationService,
    private router:         Router,
    private projectService: ProjectService,
    private toast:          ToastService,
  ) {}

  toggle(): void {
    this.open.update((v) => !v);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent): void {
    if (!(e.target as HTMLElement).closest('.notif-bell-wrapper')) {
      this.open.set(false);
    }
  }

  onNotifClick(n: INotification): void {
    if (n.type === 'project.invited') return;
    if (!n.read) this.notifService.markRead(n.id).subscribe();
    this.open.set(false);
    if (!this.canOpen(n)) return;
    // ?task= opens the task itself on the project's page.
    this.router.navigate(['/projects', n.projectId], n.taskId ? { queryParams: { task: n.taskId } } : {});
  }

  /** Its project's page, while the user is a member of the project: the API only names those. */
  canOpen(n: INotification): boolean {
    return n.type !== 'project.invited' && !!n.projectId && !!n.projectName;
  }

  markAllRead(): void {
    this.notifService.markAllRead().subscribe();
  }

  loadMore(): void {
    this.notifService.loadMore()?.subscribe({ error: () => undefined });
  }

  acceptInvitation(e: MouseEvent, n: INotification): void {
    e.stopPropagation();
    const invitationId = n.metadata?.['invitationId'] as string;
    if (!invitationId || this.processing()) return;
    this.processing.set(n.id);
    this.notifService.acceptInvitation(invitationId).subscribe({
      next: (res) => {
        this.notifService.markRead(n.id).subscribe();
        this.notifService.removeById(n.id);
        this.processing.set(null);
        this.open.set(false);
        this.projectService.loadAll().subscribe();
        if (res.data?.projectId) this.router.navigate(['/projects', res.data.projectId]);
      },
      error: (err: HttpErrorResponse) => this.answerFailed(n, err),
    });
  }

  declineInvitation(e: MouseEvent, n: INotification): void {
    e.stopPropagation();
    const invitationId = n.metadata?.['invitationId'] as string;
    if (!invitationId || this.processing()) return;
    this.processing.set(n.id);
    this.notifService.declineInvitation(invitationId).subscribe({
      next: () => {
        this.notifService.markRead(n.id).subscribe();
        this.notifService.removeById(n.id);
        this.processing.set(null);
      },
      error: (err: HttpErrorResponse) => this.answerFailed(n, err),
    });
  }

  /** Says why the invitation could not be answered; one already used, declined or expired leaves the list. */
  private answerFailed(n: INotification, err: HttpErrorResponse): void {
    this.processing.set(null);
    if (isReportedGlobally(err)) return;
    // These answers come in Spanish from the API (project.service.ts).
    const known = err.status === 400 || err.status === 403;
    this.toast.error(known && err.error?.message ? err.error.message : 'No se pudo responder la invitación.');
    if (err.status === 400) {
      this.notifService.markRead(n.id).subscribe({ error: () => undefined });
      this.notifService.removeById(n.id);
    }
  }

  icon(type: INotification['type']): IconName {
    if (type === 'task.assigned')   return 'clipboard-list';
    if (type === 'comment.mention') return 'at-sign';
    if (type === 'comment.created') return 'message-square';
    if (type === 'project.invited') return 'mail';
    if (type === 'project.transferred') return 'crown';
    if (type === 'member.role_changed') return 'user-cog';
    if (type === 'task.due') return 'alarm-clock';
    return 'user';
  }
}
