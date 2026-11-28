import { Component, Input, Output, EventEmitter, OnInit, HostListener, signal, computed } from '@angular/core';
import { SlicePipe } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, of, Observable } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { TaskService } from '../../services/task.service';
import { LabelService } from '../../services/label.service';
import { ToastService } from '../../../../core/services/toast.service';
import { TaskCommentsComponent } from '../task-comments/task-comments.component';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ITask, ITaskAssignee, ICreateTaskRequest, IUpdateTaskRequest, TaskStatus, TaskPriority } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { parseApiError } from '../../../../shared/utils/api-error.utils';

const PRESET_COLORS = ['#ef4444','#f97316','#eab308','#22c55e','#3b82f6','#8b5cf6','#ec4899'];

@Component({
  selector: 'app-task-modal',
  standalone: true,
  imports: [ReactiveFormsModule, TaskCommentsComponent, SlicePipe],
  templateUrl: './task-modal.component.html',
})
export class TaskModalComponent implements OnInit {
  @Input() projectId!: string;
  @Input() members: IProjectMember[] = [];
  @Input() task: ITask | null = null;
  @Input() defaultStatus: TaskStatus = 'TODO';
  @Input() currentUserRole: 'OWNER' | 'ADMIN' | 'MEMBER' = 'MEMBER';
  @Output() closed  = new EventEmitter<void>();
  @Output() saved   = new EventEmitter<ITask>();

  form!: FormGroup;
  readonly loading = signal(false);
  readonly error   = signal('');

  readonly statuses: TaskStatus[]   = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
  readonly priorities: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

  readonly statusLabels: Record<TaskStatus, string> = {
    BACKLOG: 'Backlog', TODO: 'Por hacer', IN_PROGRESS: 'En progreso',
    IN_REVIEW: 'En revisión', DONE: 'Completado',
  };
  readonly priorityLabels: Record<TaskPriority, string> = {
    LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta', CRITICAL: 'Crítica',
  };

  // Assignees
  readonly selectedAssigneeIds    = signal<Set<string>>(new Set());
  readonly assigneeDropdownOpen   = signal(false);

  @HostListener('document:click')
  onDocumentClick(): void { this.assigneeDropdownOpen.set(false); }

  toggleAssigneeDropdown(e: Event): void {
    e.stopPropagation();
    this.assigneeDropdownOpen.update((v) => !v);
  }

  get assigneeTriggerLabel(): string {
    const ids = this.selectedAssigneeIds();
    if (ids.size === 0) return 'Sin asignar';
    if (ids.size === 1) {
      const id = [...ids][0];
      return this.members.find((m) => m.userId === id)?.user?.name ?? '1 persona';
    }
    return `${ids.size} personas asignadas`;
  }

  selectedMembers() {
    return this.members.filter((m) => this.selectedAssigneeIds().has(m.userId));
  }

  // Labels
  readonly selectedIds   = signal<Set<string>>(new Set());
  readonly showNewLabel  = signal(false);
  readonly newLabelName  = signal('');
  readonly newLabelColor = signal(PRESET_COLORS[0]);
  readonly creatingLabel = signal(false);
  readonly presetColors  = PRESET_COLORS;

  // Label editing
  readonly editingLabelId    = signal<string | null>(null);
  readonly editLabelName     = signal('');
  readonly editLabelColor    = signal(PRESET_COLORS[0]);
  readonly savingLabel       = signal(false);

  get isEdit(): boolean { return !!this.task; }

  /** Whether the current user can delete this task */
  get canDelete(): boolean {
    if (!this.task) return false;
    if (this.currentUserRole === 'OWNER' || this.currentUserRole === 'ADMIN') return true;
    const myId = this.auth.currentUser()?.id;
    if (!myId) return false;
    return this.task.creatorId === myId ||
      (this.task.assignees?.some((a) => a.userId === myId) ?? false);
  }

  constructor(
    private fb:           FormBuilder,
    private taskService:  TaskService,
    public  labelService: LabelService,
    private toast:        ToastService,
    private confirm:      ConfirmDialogService,
    private auth:         AuthService,
  ) {}

  ngOnInit(): void {
    this.form = this.fb.group({
      title:       [this.task?.title       ?? '',   Validators.required],
      description: [this.task?.description ?? ''],
      status:      [this.task?.status      ?? this.defaultStatus],
      priority:    [this.task?.priority    ?? 'MEDIUM'],
      dueDate:     [this.task?.dueDate ? this.toDateInputValue(this.task.dueDate) : ''],
    });

    this.labelService.load(this.projectId).subscribe();

    if (this.task?.assignees) {
      this.selectedAssigneeIds.set(new Set(this.task.assignees.map((a) => a.userId)));
    }
    if (this.task?.labels) {
      this.selectedIds.set(new Set(this.task.labels.map((l) => l.label.id)));
    }
  }

  toggleAssignee(userId: string): void {
    this.selectedAssigneeIds.update((set) => {
      const next = new Set(set);
      next.has(userId) ? next.delete(userId) : next.add(userId);
      return next;
    });
  }

  isAssigneeSelected(userId: string): boolean {
    return this.selectedAssigneeIds().has(userId);
  }

  toggleLabel(id: string): void {
    this.selectedIds.update((set) => {
      const next = new Set(set);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  isSelected(id: string): boolean { return this.selectedIds().has(id); }

  createLabel(): void {
    const name = this.newLabelName().trim();
    if (!name) return;
    this.creatingLabel.set(true);
    this.labelService.create(this.projectId, name, this.newLabelColor()).subscribe({
      next: (res) => {
        if (res.data) this.toggleLabel(res.data.id);
        this.newLabelName.set('');
        this.newLabelColor.set(PRESET_COLORS[0]);
        this.showNewLabel.set(false);
        this.creatingLabel.set(false);
      },
      error: () => this.creatingLabel.set(false),
    });
  }

  startEditLabel(id: string, name: string, color: string, e: Event): void {
    e.stopPropagation();
    this.editingLabelId.set(id);
    this.editLabelName.set(name);
    this.editLabelColor.set(color);
  }

  cancelEditLabel(): void { this.editingLabelId.set(null); }

  saveEditLabel(): void {
    const id   = this.editingLabelId();
    const name = this.editLabelName().trim();
    if (!id || !name) return;
    this.savingLabel.set(true);
    this.labelService.update(this.projectId, id, name, this.editLabelColor()).subscribe({
      next: () => { this.savingLabel.set(false); this.editingLabelId.set(null); },
      error: () => this.savingLabel.set(false),
    });
  }

  async deleteLabel(id: string, name: string, e: Event): Promise<void> {
    e.stopPropagation();
    const confirmed = await this.confirm.confirm({
      title:        'Eliminar etiqueta',
      message:      `¿Eliminar la etiqueta "${name}"? Se quitará de todas las tareas.`,
      confirmLabel: 'Eliminar',
    });
    if (!confirmed) return;
    this.selectedIds.update((set) => { const next = new Set(set); next.delete(id); return next; });
    this.labelService.delete(this.projectId, id).subscribe();
  }

  close(): void { this.closed.emit(); }

  submit(): void {
    if (this.form.invalid) return;

    this.loading.set(true);
    this.error.set('');

    const value = this.form.value;
    const dto = {
      title:       value.title,
      description: value.description || undefined,
      status:      value.status,
      priority:    value.priority,
      assigneeIds: [...this.selectedAssigneeIds()],
      dueDate:     value.dueDate     || undefined,
    };

    if (this.isEdit) {
      // Labels go first: changing them needs the same permission as editing the task, and it must be
      // checked against the task as it is now (this save may unassign the current user). The PUT then
      // returns the task with its new labels.
      this.syncLabels(this.task!.id).pipe(
        switchMap(() => this.taskService.update(this.projectId, this.task!.id, dto as IUpdateTaskRequest)),
      ).subscribe({
        next:  (res) => this.finishSave(res.data!, 'Tarea actualizada.'),
        error: (err: HttpErrorResponse) => this.failSave(err),
      });
      return;
    }

    this.taskService.create(this.projectId, dto as ICreateTaskRequest).subscribe({
      next: (res) => {
        const savedTask = res.data!;
        this.syncLabels(savedTask.id).subscribe({
          next:  () => this.finishSave(savedTask, 'Tarea creada.'),
          // The task exists already; only its labels could not be saved.
          error: () => this.finishSave(savedTask, 'Tarea creada, pero no se pudieron guardar las etiquetas.', true),
        });
      },
      error: (err: HttpErrorResponse) => this.failSave(err),
    });
  }

  private finishSave(task: ITask, message: string, isError = false): void {
    this.loading.set(false);
    if (isError) this.toast.error(message);
    else this.toast.success(message);
    this.saved.emit(task);
    this.close();
  }

  private failSave(err: HttpErrorResponse): void {
    this.loading.set(false);
    this.error.set(parseApiError(err).message);
  }

  private syncLabels(taskId: string): Observable<null> {
    const original = new Set(this.task?.labels?.map((l) => l.label.id) ?? []);
    const selected  = this.selectedIds();
    // Only add labels that still exist in this project; removals are harmless even if the label is gone.
    const existing = new Set(this.labelService.labels().map((l) => l.id));
    const toAdd    = [...selected].filter((id) => !original.has(id) && existing.has(id));
    const toRemove = [...original].filter((id) => !selected.has(id));
    const calls = [
      ...toAdd.map((id)    => this.labelService.addToTask(this.projectId, id, taskId)),
      ...toRemove.map((id) => this.labelService.removeFromTask(this.projectId, id, taskId)),
    ];
    return calls.length ? forkJoin(calls).pipe(map(() => null)) : of(null);
  }

  async deleteTask(): Promise<void> {
    if (!this.task) return;
    const confirmed = await this.confirm.confirm({
      title:        'Eliminar tarea',
      message:      `¿Eliminar "${this.task.title}"? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar tarea',
    });
    if (!confirmed) return;
    this.taskService.delete(this.projectId, this.task.id).subscribe({
      next: () => {
        this.toast.success('Tarea eliminada.');
        this.close();
      },
    });
  }

  private toDateInputValue(date: string): string {
    return new Date(date).toISOString().split('T')[0];
  }
}
