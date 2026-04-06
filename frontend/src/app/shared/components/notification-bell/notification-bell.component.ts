import { Component, signal, HostListener } from '@angular/core';
import { Router } from '@angular/router';
import { ProjectService } from '../../../features/projects/services/project.service';
import { NotificationService } from '../../../core/services/notification.service';
import { INotification } from '../../interfaces/notification.interface';

@Component({
  selector: 'app-notification-bell',
  standalone: true,
  templateUrl: './notification-bell.component.html',
})
export class NotificationBellComponent {
  readonly open       = signal(false);
  readonly processing = signal<string | null>(null);

  constructor(
    public  notifService:   NotificationService,
    private router:         Router,
    private projectService: ProjectService,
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
    if (n.projectId) this.router.navigate(['/projects', n.projectId]);
  }

  markAllRead(): void {
    this.notifService.markAllRead().subscribe();
  }

  loadMore(): void {
    this.notifService.loadMore()?.subscribe();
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
      error: () => this.processing.set(null),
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
      error: () => this.processing.set(null),
    });
  }

  icon(type: INotification['type']): string {
    if (type === 'task.assigned')   return '📋';
    if (type === 'comment.created') return '💬';
    if (type === 'project.invited') return '✉️';
    return '👤';
  }
}
