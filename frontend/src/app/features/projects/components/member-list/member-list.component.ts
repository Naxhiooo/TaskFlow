import { Component, Input, computed, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { LowerCasePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { IProject, IProjectInvitation } from '../../../../shared/interfaces/project.interface';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';

@Component({
  selector: 'app-member-list',
  standalone: true,
  imports: [ReactiveFormsModule, InitialsPipe, LowerCasePipe],
  templateUrl: './member-list.component.html',
})
export class MemberListComponent {
  @Input() project!: IProject;

  inviteForm: FormGroup;
  readonly inviteLoading = signal(false);
  readonly inviteError   = signal('');
  readonly inviteSuccess = signal('');
  /** The invitation being cancelled or sent again. */
  readonly busyInvite    = signal<string | null>(null);

  readonly canManageMembers = computed(() => {
    const uid  = this.auth.currentUser()?.id;
    const role = this.project?.members?.find((m) => m.userId === uid)?.role;
    return role === 'OWNER' || role === 'ADMIN';
  });

  constructor(
    private projectService: ProjectService,
    private auth:           AuthService,
    private fb:             FormBuilder,
    private confirm:        ConfirmDialogService,
    private toast:          ToastService,
  ) {
    this.inviteForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
    });
  }

  invite(): void {
    if (this.inviteForm.invalid) return;
    this.inviteError.set('');
    this.inviteSuccess.set('');
    this.inviteLoading.set(true);

    this.projectService.inviteMember(this.project.id, this.inviteForm.value).subscribe({
      next: (res) => {
        this.inviteLoading.set(false);
        this.inviteSuccess.set(res.data?.emailSent === false
          ? 'Invitación creada. No se pudo enviar el correo, pero la persona la verá en sus notificaciones.'
          : 'Invitación enviada correctamente.');
        this.inviteForm.reset();
        this.projectService.loadById(this.project.id).subscribe();
        setTimeout(() => this.inviteSuccess.set(''), 4000);
      },
      error: (err: HttpErrorResponse) => {
        this.inviteLoading.set(false);
        this.inviteError.set(this.messageFor(err, 'No se pudo enviar la invitación.'));
      },
    });
  }

  isExpired(invite: IProjectInvitation): boolean {
    return new Date(invite.expiresAt).getTime() <= Date.now();
  }

  expiryLabel(invite: IProjectInvitation): string {
    if (this.isExpired(invite)) return 'Invitación vencida';
    return `Vence el ${new Date(invite.expiresAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`;
  }

  /** Like sending them, only the owner manages invitations as ADMIN. */
  canManageInvite(invite: IProjectInvitation): boolean {
    if (!this.canManageMembers()) return false;
    if (invite.role !== 'ADMIN') return true;
    const uid = this.auth.currentUser()?.id;
    return this.project?.members?.some((m) => m.userId === uid && m.role === 'OWNER') ?? false;
  }

  resend(invite: IProjectInvitation): void {
    this.busyInvite.set(invite.id);
    this.projectService.resendInvitation(this.project.id, invite.id).subscribe({
      next: () => {
        this.busyInvite.set(null);
        this.toast.success(`Invitación reenviada a ${invite.email}.`);
        this.projectService.loadById(this.project.id).subscribe();
      },
      error: (err: HttpErrorResponse) => this.inviteActionFailed(err, 'No se pudo reenviar la invitación.'),
    });
  }

  async cancel(invite: IProjectInvitation): Promise<void> {
    const confirmed = await this.confirm.confirm({
      title:        'Cancelar invitación',
      message:      `¿Cancelar la invitación de "${invite.email}"? El enlace que recibió dejará de funcionar.`,
      confirmLabel: 'Cancelar invitación',
    });
    if (!confirmed) return;
    this.busyInvite.set(invite.id);
    this.projectService.cancelInvitation(this.project.id, invite.id).subscribe({
      next: () => {
        this.busyInvite.set(null);
        this.toast.success('Invitación cancelada.');
        this.projectService.loadById(this.project.id).subscribe();
      },
      error: (err: HttpErrorResponse) => this.inviteActionFailed(err, 'No se pudo cancelar la invitación.'),
    });
  }

  /**
   * The invitation requests show their errors here (inlineErrors). The API answers them in Spanish, also a
   * failed email (502); any other server failure only says "Internal server error".
   */
  private messageFor(err: HttpErrorResponse, fallback: string): string {
    if (err.status === 0) return 'No hay conexión con el servidor. Inténtalo de nuevo.';
    if (err.status >= 500 && err.status !== 502) return 'El servidor tuvo un problema. Inténtalo de nuevo en unos momentos.';
    return err.error?.message ?? fallback;
  }

  private inviteActionFailed(err: HttpErrorResponse, fallback: string): void {
    this.busyInvite.set(null);
    this.toast.error(this.messageFor(err, fallback));
    // Accepted, declined or cancelled meanwhile: show the list as it is now.
    if (err.status === 404) this.projectService.loadById(this.project.id).subscribe();
  }

  async remove(userId: string, memberName: string): Promise<void> {
    const confirmed = await this.confirm.confirm({
      title:        'Remover miembro',
      message:      `¿Remover a "${memberName}" del proyecto?`,
      confirmLabel: 'Remover',
    });
    if (!confirmed) return;
    this.projectService.removeMember(this.project.id, userId).subscribe({
      next: () => this.projectService.loadById(this.project.id).subscribe(),
      error: (err: HttpErrorResponse) => {
        if (isReportedGlobally(err)) return;
        if (err.status === 404) {
          this.toast.error('Esa persona ya no es miembro del proyecto.');
          this.projectService.loadById(this.project.id).subscribe();
          return;
        }
        this.toast.error(err.status === 403 ? 'No tienes permiso para remover miembros.' : 'No se pudo remover al miembro.');
      },
    });
  }
}
