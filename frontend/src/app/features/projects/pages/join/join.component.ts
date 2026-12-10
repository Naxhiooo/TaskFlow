import { Component, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProjectService } from '../../services/project.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-join',
  standalone: true,
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './join.component.html',
})
export class JoinComponent implements OnInit {
  readonly status  = signal<'loading' | 'success' | 'declined' | 'error'>('loading');
  readonly message = signal('');

  constructor(
    private route:          ActivatedRoute,
    private router:         Router,
    private projectService: ProjectService,
  ) {}

  ngOnInit(): void {
    const token  = this.route.snapshot.queryParams['token'];
    const action = this.route.snapshot.queryParams['action'];

    if (!token) {
      this.status.set('error');
      this.message.set('Enlace de invitación no válido.');
      return;
    }

    if (action === 'decline') {
      this.projectService.declineInvitation(token).subscribe({
        next: () => this.status.set('declined'),
        error: (err) => {
          this.status.set('error');
          this.message.set(err.error?.message ?? 'No se pudo procesar la invitación.');
        },
      });
      return;
    }

    this.projectService.acceptInvitation(token).subscribe({
      next: (res) => {
        this.status.set('success');
        setTimeout(() => this.router.navigate(['/projects', res.data!.projectId]), 2000);
      },
      error: (err) => {
        this.status.set('error');
        this.message.set(err.error?.message ?? 'No se pudo aceptar la invitación.');
      },
    });
  }
}
