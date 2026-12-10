import { Component, Input, computed, signal, ChangeDetectionStrategy } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { LowerCasePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { IProject, IProjectInvitation, IProjectMember, ProjectRole } from '../../../../shared/interfaces/project.interface';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { ROLE_LABELS, can, outranks } from '../../../../shared/utils/permissions';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-member-list',
  standalone: true,
  imports: [ReactiveFormsModule, InitialsPipe, LowerCasePipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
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
  /** The member whose role or membership is changing. */
  readonly busyMember    = signal<string | null>(null);

  readonly roleLabels = ROLE_LABELS;

  /** The current user's role in this project (config: shared/utils/permissions). */
  readonly myRole = computed<ProjectRole | null>(() => {
    const uid = this.auth.currentUser()?.id;
    return this.project?.members?.find((m) => m.userId === uid)?.role ?? null;
  });
  readonly canManageMembers = computed(() => can(this.myRole(), 'member.manage'));
  readonly canChangeRoles   = computed(() => can(this.myRole(), 'member.changeRole'));
  /** Only the owner invites ADMINs, as only a role above can manage one. */
  readonly canInviteAdmins  = computed(() => outranks(this.myRole(), 'ADMIN'));

  constructor(
    private projectService: ProjectService,
    private auth:           AuthService,
    private fb:             FormBuilder,
    private confirm:        ConfirmDialogService,
    private toast:          ToastService,
    private router:         Router,
  ) {
    this.inviteForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      role:  ['MEMBER'],
    });
  }

  isMe(member: IProjectMember): boolean {
    return member.userId === this.auth.currentUser()?.id;
  }

  /** Someone below one's own role can be removed: an ADMIN removes MEMBERs; the owner, anyone else. */
  canRemove(member: IProjectMember): boolean {
    return !this.isMe(member) && can(this.myRole(), 'member.manage') && outranks(this.myRole(), member.role);
  }

  invite(): void {
    if (this.inviteForm.invalid) return;
    this.inviteError.set('');
    this.inviteSuccess.set('');
    this.inviteLoading.set(true);

    const { email, role } = this.inviteForm.value;
    this.projectService.inviteMember(this.project.id, { email, role: this.canInviteAdmins() ? role : 'MEMBER' }).subscribe({
      next: (res) => {
        this.inviteLoading.set(false);
        // The same answer whether or not the address has an account (the API does not say).
        this.inviteSuccess.set(res.data?.emailSent === false
          ? `Invitación creada para ${email}, pero no se pudo enviar el correo. Reenvíala desde la lista.`
          : `Invitación enviada a ${email}.`);
        this.inviteForm.reset({ email: '', role: 'MEMBER' });
        this.projectService.loadById(this.project.id).subscribe();
        setTimeout(() => this.inviteSuccess.set(''), 5000);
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

  /** Invitations are managed below one's own role: only the owner manages those for ADMIN. */
  canManageInvite(invite: IProjectInvitation): boolean {
    return this.canManageMembers() && outranks(this.myRole(), invite.role);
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

  /** The owner makes a member an ADMIN or a MEMBER. */
  changeRole(member: IProjectMember, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const role = select.value as 'ADMIN' | 'MEMBER';
    if (role === member.role) return;
    this.busyMember.set(member.userId);
    this.projectService.changeMemberRole(this.project.id, member.userId, role).subscribe({
      next: () => {
        this.busyMember.set(null);
        this.toast.success(`${member.user?.name ?? 'El miembro'} ahora es ${ROLE_LABELS[role].toLowerCase()}.`);
        this.projectService.loadById(this.project.id).subscribe();
      },
      error: (err: HttpErrorResponse) => {
        select.value = member.role;
        this.memberActionFailed(err, 'No se pudo cambiar el rol.');
      },
    });
  }

  /** The owner hands the project over and stays as ADMIN. */
  async transfer(member: IProjectMember): Promise<void> {
    const name = member.user?.name ?? 'este miembro';
    const confirmed = await this.confirm.confirm({
      title:        'Transferir la propiedad',
      message:      `¿Hacer a "${name}" dueño de "${this.project.name}"? Tú pasarás a ser administrador, y solo el nuevo dueño podrá devolverte la propiedad.`,
      confirmLabel: 'Transferir',
    });
    if (!confirmed) return;
    this.busyMember.set(member.userId);
    this.projectService.transferOwnership(this.project.id, member.userId).subscribe({
      next: () => {
        this.busyMember.set(null);
        this.toast.success(`${name} es ahora el dueño del proyecto.`);
        this.projectService.loadById(this.project.id).subscribe();
      },
      error: (err: HttpErrorResponse) => this.memberActionFailed(err, 'No se pudo transferir la propiedad.'),
    });
  }

  /** Anyone but the owner leaves the project. */
  async leave(): Promise<void> {
    const confirmed = await this.confirm.confirm({
      title:        'Salir del proyecto',
      message:      `¿Salir de "${this.project.name}"? Dejarás de ver sus tareas y se quitarán tus asignaciones. Para volver necesitarás otra invitación.`,
      confirmLabel: 'Salir del proyecto',
    });
    if (!confirmed) return;
    this.busyMember.set(this.auth.currentUser()?.id ?? null);
    this.projectService.leave(this.project.id).subscribe({
      next: () => {
        this.busyMember.set(null);
        this.toast.success(`Saliste de "${this.project.name}".`);
        this.router.navigate(['/projects']);
      },
      error: (err: HttpErrorResponse) => this.memberActionFailed(err, 'No se pudo salir del proyecto.'),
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

  private memberActionFailed(err: HttpErrorResponse, fallback: string): void {
    this.busyMember.set(null);
    this.toast.error(err.status === 403 ? 'No tienes permiso para hacer eso en este proyecto.' : this.messageFor(err, fallback));
    // Someone else changed the members meanwhile: show them as they are now.
    if (err.status === 403 || err.status === 404 || err.status === 409) this.projectService.loadById(this.project.id).subscribe();
  }

  async remove(member: IProjectMember): Promise<void> {
    const memberName = member.user?.name ?? '';
    const confirmed = await this.confirm.confirm({
      title:        'Remover miembro',
      message:      `¿Remover a "${memberName}" del proyecto?`,
      confirmLabel: 'Remover',
    });
    if (!confirmed) return;
    this.projectService.removeMember(this.project.id, member.userId).subscribe({
      next: () => this.projectService.loadById(this.project.id).subscribe(),
      error: (err: HttpErrorResponse) => {
        if (isReportedGlobally(err)) return;
        if (err.status === 404) {
          this.toast.error('Esa persona ya no es miembro del proyecto.');
          this.projectService.loadById(this.project.id).subscribe();
          return;
        }
        this.toast.error(err.status === 403 ? 'No tienes permiso para remover a este miembro.' : 'No se pudo remover al miembro.');
      },
    });
  }
}
