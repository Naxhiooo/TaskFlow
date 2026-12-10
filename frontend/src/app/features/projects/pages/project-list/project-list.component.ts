import { Component, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ProjectService } from '../../services/project.service';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { AuthService } from '../../../auth/services/auth.service';
import { can } from '../../../../shared/utils/permissions';
import { IArchivedProject } from '../../../../shared/interfaces/project.interface';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-project-list',
  standalone: true,
  imports: [RouterLink, ReactiveFormsModule, DateFormatPipe, LoadErrorComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './project-list.component.html',
})
export class ProjectListComponent implements OnInit {
  showModal = signal(false);
  form: FormGroup;

  constructor(
    public  projectService: ProjectService,
    public  auth:           AuthService,
    private fb:             FormBuilder,
    private toast:          ToastService,
    private confirm:        ConfirmDialogService,
  ) {
    // Same limits as the API (backend/src/routes/project.routes.ts).
    this.form = this.fb.group({
      name:        ['', [Validators.required, Validators.minLength(2), Validators.maxLength(200)]],
      description: ['', [Validators.maxLength(5000)]],
    });
  }

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    this.projectService.loadAll().subscribe();
    this.projectService.loadArchived().subscribe();
  }

  openModal(): void  { this.showModal.set(true); }
  closeModal(): void { this.showModal.set(false); this.form.reset(); }

  create(): void {
    if (this.form.invalid) return;
    this.projectService.create(this.form.value).subscribe({
      next: () => {
        this.toast.success('Proyecto creado exitosamente.');
        this.closeModal();
      },
      error: (err: unknown) => {
        if (!isReportedGlobally(err)) this.toast.error('No se pudo crear el proyecto. Revisa el nombre y la descripción.');
      },
    });
  }

  async deleteProject(e: MouseEvent, projectId: string, projectName: string): Promise<void> {
    e.preventDefault();
    e.stopPropagation();
    const confirmed = await this.confirm.confirm({
      title:        'Eliminar proyecto',
      message:      `"${projectName}" desaparecerá para todos sus miembros. Podrás restaurarlo durante 30 días desde «Archivados»; después se borra para siempre, con todas sus tareas.`,
      confirmLabel: 'Eliminar proyecto',
      requireText:  projectName,
    });
    if (!confirmed) return;
    this.projectService.delete(projectId, projectName).subscribe({
      next: () => {
        this.toast.success(`"${projectName}" se movió a Archivados.`);
        this.projectService.loadArchived().subscribe();
      },
      error: (err: HttpErrorResponse) => {
        if (isReportedGlobally(err)) return;
        this.toast.error(err.status === 403 ? 'Solo el dueño puede eliminar el proyecto.' : 'No se pudo eliminar el proyecto.');
      },
    });
  }

  restore(project: IArchivedProject): void {
    this.projectService.restore(project.id).subscribe({
      next: () => {
        this.toast.success(`"${project.name}" se restauró.`);
        this.projectService.loadAll().subscribe();
      },
      error: (err: HttpErrorResponse) => {
        if (!isReportedGlobally(err)) this.toast.error('No se pudo restaurar el proyecto.');
      },
    });
  }

  /** "31 dic": when the purge removes a deleted project for good. */
  purgeDay(project: IArchivedProject): string {
    return new Date(project.purgeAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  }

  /** Only the owner deletes a project (shared/utils/permissions). */
  isOwner(projectId: string): boolean {
    const uid = this.auth.currentUser()?.id;
    const project = this.projectService.projects().find((p) => p.id === projectId);
    return can(project?.members?.find((m) => m.userId === uid)?.role, 'project.delete');
  }
}
