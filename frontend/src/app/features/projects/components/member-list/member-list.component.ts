import { Component, Input, computed, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { LowerCasePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { IProject } from '../../../../shared/interfaces/project.interface';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';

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
      next: () => {
        this.inviteLoading.set(false);
        this.inviteSuccess.set('Invitación enviada correctamente.');
        this.inviteForm.reset();
        this.projectService.loadById(this.project.id).subscribe();
        setTimeout(() => this.inviteSuccess.set(''), 4000);
      },
      error: (err: HttpErrorResponse) => {
        this.inviteLoading.set(false);
        this.inviteError.set(err.error?.message ?? 'No se pudo enviar la invitación.');
      },
    });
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
    });
  }
}
