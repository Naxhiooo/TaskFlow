import { Component, OnInit, signal } from '@angular/core';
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

@Component({
  selector: 'app-project-list',
  standalone: true,
  imports: [RouterLink, ReactiveFormsModule, DateFormatPipe, LoadErrorComponent],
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
      message:      `¿Seguro que deseas eliminar "${projectName}"? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar proyecto',
    });
    if (!confirmed) return;
    this.projectService.delete(projectId).subscribe({
      next: () => this.toast.success('Proyecto eliminado.'),
      error: (err: HttpErrorResponse) => {
        if (isReportedGlobally(err)) return;
        this.toast.error(err.status === 403 ? 'Solo el dueño puede eliminar el proyecto.' : 'No se pudo eliminar el proyecto.');
      },
    });
  }

  isOwner(projectId: string): boolean {
    const uid = this.auth.currentUser()?.id;
    const project = this.projectService.projects().find((p) => p.id === projectId);
    return project?.members?.some((m) => m.userId === uid && m.role === 'OWNER') ?? false;
  }
}
