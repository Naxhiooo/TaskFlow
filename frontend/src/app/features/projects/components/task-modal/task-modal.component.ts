import { Component, Input, Output, EventEmitter, OnInit, HostListener, ViewChild, ElementRef, Injector, afterNextRender, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { SlicePipe } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { TaskService } from '../../services/task.service';
import { LabelService } from '../../services/label.service';
import { ToastService } from '../../../../core/services/toast.service';
import { TaskCommentsComponent } from '../task-comments/task-comments.component';
import { ActivityFeedComponent } from '../activity-feed/activity-feed.component';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { TextOnPipe } from '../../../../shared/pipes/text-on.pipe';
import { LABEL_COLORS } from '../../../../shared/utils/color.utils';
import { AuthService } from '../../../auth/services/auth.service';
import { ITask, ITaskAssignee, ICreateTaskRequest, IUpdateTaskRequest, TaskStatus, TaskPriority } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { parseApiError } from '../../../../shared/utils/api-error.utils';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { toDateOnly } from '../../../../shared/utils/date-only.utils';
import { can, canEditTask } from '../../../../shared/utils/permissions';
import { linksIn } from '../../../../shared/utils/links';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

/** The editable fields of a task, normalised so that two drafts are equal when nothing really changed. */
interface TaskDraft {
  title:       string;
  description: string | null;
  status:      TaskStatus;
  priority:    TaskPriority;
  dueDate:     string | null;   // calendar day, YYYY-MM-DD
  assigneeIds: string[];        // sorted
  labelIds:    string[];        // sorted
}

const blankToNull = (text: string | null | undefined): string | null => (text && text.trim() ? text : null);
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

const draftFromTask = (task: ITask): TaskDraft => ({
  title:       task.title,
  description: blankToNull(task.description),
  status:      task.status,
  priority:    task.priority,
  dueDate:     toDateOnly(task.dueDate),
  assigneeIds: (task.assignees ?? []).map((a) => a.userId).sort(),
  labelIds:    (task.labels ?? []).map((l) => l.label.id).sort(),
});

@Component({
  selector: 'app-task-modal',
  standalone: true,
  imports: [ReactiveFormsModule, TaskCommentsComponent, ActivityFeedComponent, SlicePipe, TextOnPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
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
  /** The task's history, under its comments: closed until asked for. */
  readonly showHistory = signal(false);
  readonly error   = signal('');

  // The version being edited: saving sends only what differs from it, plus its updatedAt, so the API can
  // refuse the save if someone else changed the task in the meantime instead of silently undoing it.
  private base: TaskDraft | null = null;
  private baseUpdatedAt = '';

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

  @ViewChild('assigneeTrigger') private assigneeTrigger?: ElementRef<HTMLButtonElement>;

  /** Escape closes the open list of members first, and the modal only on a second press. */
  closeAssigneeDropdown(e: Event): void {
    if (!this.assigneeDropdownOpen()) return;
    e.stopPropagation();
    this.assigneeDropdownOpen.set(false);
    this.assigneeTrigger?.nativeElement.focus();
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
  readonly newLabelColor = signal(LABEL_COLORS[0].value);
  readonly creatingLabel = signal(false);
  readonly presetColors  = LABEL_COLORS;

  // Label editing
  readonly editingLabelId    = signal<string | null>(null);
  readonly editLabelName     = signal('');
  readonly editLabelColor    = signal(LABEL_COLORS[0].value);
  readonly savingLabel       = signal(false);

  private readonly host     = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /**
   * Moves the focus once the next change is on screen. Editing, saving or deleting a label replaces the button
   * that had it, and the focus would otherwise fall out of the dialog.
   */
  private focusSoon(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }

  get isEdit(): boolean { return !!this.task; }

  /** The web addresses in the description, each once: the field shows text only, so they are listed under it. */
  get descriptionLinks(): string[] {
    const text: string = this.form?.get('description')?.value ?? '';
    if (text !== this.links.text) this.links = { text, list: linksIn(text) };
    return this.links.list;
  }
  private links: { text: string; list: string[] } = { text: '', list: [] };

  /** Renaming, recoloring or deleting a label changes every task that carries it: ADMIN and OWNER. */
  get canManageLabels(): boolean { return can(this.currentUserRole, 'label.manage'); }

  /** Whether the current user can delete this task: whoever can edit it. */
  get canDelete(): boolean {
    return !!this.task && canEditTask(this.currentUserRole, this.auth.currentUser()?.id, this.task);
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
    this.base = this.task ? draftFromTask(this.task) : null;
    this.baseUpdatedAt = this.task?.updatedAt ?? '';
    this.form = this.fb.group({
      title:       [this.base?.title       ?? '',   Validators.required],
      description: [this.base?.description ?? ''],
      status:      [this.base?.status      ?? this.defaultStatus],
      priority:    [this.base?.priority    ?? 'MEDIUM'],
      dueDate:     [this.base?.dueDate     ?? ''],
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
        this.newLabelColor.set(LABEL_COLORS[0].value);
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
    this.focusSoon('.label-edit-input');
  }

  cancelEditLabel(): void {
    const id = this.editingLabelId();
    this.editingLabelId.set(null);
    if (id) this.focusSoon(`#label-chip-${id}`);
  }

  saveEditLabel(): void {
    const id   = this.editingLabelId();
    const name = this.editLabelName().trim();
    if (!id || !name) return;
    this.savingLabel.set(true);
    this.labelService.update(this.projectId, id, name, this.editLabelColor()).subscribe({
      next: () => { this.savingLabel.set(false); this.editingLabelId.set(null); this.focusSoon(`#label-chip-${id}`); },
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
    // Back on the label, not on «Eliminar»: after a click that button is hidden again.
    this.focusSoon(`#label-chip-${id}`);
    if (!confirmed) return;
    this.selectedIds.update((set) => { const next = new Set(set); next.delete(id); return next; });
    this.labelService.delete(this.projectId, id).subscribe({ next: () => this.focusSoon('.label-chip--add') });
  }

  close(): void { this.closed.emit(); }

  submit(): void {
    if (this.form.invalid) return;

    this.loading.set(true);
    this.error.set('');

    const draft = this.draftFromForm();

    if (this.isEdit) {
      const changes = this.changedFields(this.base!, draft);
      if (!Object.keys(changes).length) {
        this.loading.set(false);
        this.close();
        return;
      }

      // One request, labels included: it saves all of it or nothing, and answers the task as it ends up.
      const request: IUpdateTaskRequest = { ...changes, expectedUpdatedAt: this.baseUpdatedAt };
      this.taskService.update(this.projectId, this.task!.id, request).subscribe({
        next:  (res) => this.finishSave(res.data!, 'Tarea actualizada.'),
        error: (err: HttpErrorResponse) => {
          if (err.status === 409) this.mergeLatest(draft);
          else if (err.status === 404) this.taskGone();
          else this.failSave(err);
        },
      });
      return;
    }

    const dto: ICreateTaskRequest = {
      title:       draft.title,
      description: draft.description ?? undefined,
      status:      draft.status,
      priority:    draft.priority,
      assigneeIds: draft.assigneeIds,
      labelIds:    this.existingLabels(draft.labelIds),
      dueDate:     draft.dueDate ?? undefined,
    };

    this.taskService.create(this.projectId, dto).subscribe({
      next:  (res) => this.finishSave(res.data!, 'Tarea creada.'),
      error: (err: HttpErrorResponse) => this.failSave(err),
    });
  }

  private finishSave(task: ITask, message: string): void {
    this.loading.set(false);
    this.toast.success(message);
    this.saved.emit(task);
    this.close();
  }

  private failSave(err: HttpErrorResponse): void {
    this.loading.set(false);
    // No connection or a server failure: a toast already says so, and the form keeps what was typed.
    this.error.set(isReportedGlobally(err) ? '' : parseApiError(err).message);
  }

  /** The form as a draft; an emptied description or date is null, which the API reads as "clear it". */
  private draftFromForm(): TaskDraft {
    const value = this.form.value;
    return {
      title:       (value.title ?? '').trim(),
      description: blankToNull(value.description),
      status:      value.status,
      priority:    value.priority,
      dueDate:     value.dueDate || null,
      assigneeIds: [...this.selectedAssigneeIds()].sort(),
      labelIds:    [...this.selectedIds()].sort(),
    };
  }

  /** Only what differs from the version being edited (assignees and labels as whole lists, if they changed). */
  private changedFields(base: TaskDraft, draft: TaskDraft): IUpdateTaskRequest {
    const changes: IUpdateTaskRequest = {};
    if (draft.title       !== base.title)       changes.title       = draft.title;
    if (draft.description !== base.description) changes.description = draft.description;
    if (draft.status      !== base.status)      changes.status      = draft.status;
    if (draft.priority    !== base.priority)    changes.priority    = draft.priority;
    if (draft.dueDate     !== base.dueDate)     changes.dueDate     = draft.dueDate;
    if (!sameIds(draft.assigneeIds, base.assigneeIds)) changes.assigneeIds = draft.assigneeIds;
    if (!sameIds(draft.labelIds, base.labelIds))       changes.labelIds    = this.existingLabels(draft.labelIds);
    return changes;
  }

  /** The chosen labels still in the project's list: one deleted meanwhile is left out, not refused by the API. */
  private existingLabels(ids: string[]): string[] {
    const existing = new Set(this.labelService.labels().map((l) => l.id));
    return ids.filter((id) => existing.has(id));
  }

  /**
   * Someone else saved the task after this modal loaded it. Read it again and keep the user's edits on top:
   * fields the user did not touch take the new values, fields the user changed keep the user's value
   * (assignees and labels as whole lists). The project's labels are read again too: the new version may
   * carry one created since.
   */
  private mergeLatest(mine: TaskDraft): void {
    const base = this.base!;
    this.labelService.load(this.projectId).subscribe();
    this.taskService.reload(this.projectId, this.task!.id).subscribe({
      next: (res) => {
        const latest = res.data!;
        const theirs = draftFromTask(latest);
        const pick = <K extends keyof TaskDraft>(field: K): TaskDraft[K] => (mine[field] !== base[field] ? mine[field] : theirs[field]);

        this.task = latest;
        this.base = theirs;
        this.baseUpdatedAt = latest.updatedAt;
        this.form.patchValue({
          title:       pick('title'),
          description: pick('description') ?? '',
          status:      pick('status'),
          priority:    pick('priority'),
          dueDate:     pick('dueDate') ?? '',
        });
        this.selectedAssigneeIds.set(new Set(sameIds(mine.assigneeIds, base.assigneeIds) ? theirs.assigneeIds : mine.assigneeIds));
        this.selectedIds.set(new Set(sameIds(mine.labelIds, base.labelIds) ? theirs.labelIds : mine.labelIds));

        this.loading.set(false);
        this.error.set('Alguien más cambió esta tarea mientras la editabas. Ya ves sus cambios junto a los tuyos: revisa y vuelve a guardar.');
      },
      error: (err: HttpErrorResponse) => (err.status === 404 ? this.taskGone() : this.failSave(err)),
    });
  }

  private taskGone(): void {
    this.loading.set(false);
    this.taskService.removeFromSocket(this.task!.id);
    this.toast.error('Esta tarea ya no existe.');
    this.close();
  }

  async deleteTask(): Promise<void> {
    if (!this.task) return;
    const confirmed = await this.confirm.confirm({
      title:        'Eliminar tarea',
      message:      `¿Eliminar "${this.task.title}"? Podrás deshacerlo justo después; a los 30 días se borra para siempre.`,
      confirmLabel: 'Eliminar tarea',
    });
    if (!confirmed) return;
    const { projectId, task } = { projectId: this.projectId, task: this.task };
    this.taskService.delete(projectId, task.id).subscribe({
      next: () => {
        this.toast.successWithAction('Tarea eliminada.', {
          label: 'Deshacer',
          run: () => this.taskService.restore(projectId, task.id).subscribe({
            next:  () => this.toast.success('Tarea restaurada.'),
            error: (err: HttpErrorResponse) => {
              if (!isReportedGlobally(err)) this.toast.error('No se pudo restaurar la tarea.');
            },
          }),
        });
        this.close();
      },
    });
  }
}
