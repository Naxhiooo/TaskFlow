import { Component, Input, OnInit, OnDestroy, signal, computed, ViewChild, ElementRef } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { SlicePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { CommentService } from '../../services/comment.service';
import { TaskService } from '../../services/task.service';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { AuthService } from '../../../auth/services/auth.service';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { IComment } from '../../../../shared/interfaces/comment.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { can } from '../../../../shared/utils/permissions';

@Component({
  selector: 'app-task-comments',
  standalone: true,
  imports: [ReactiveFormsModule, SlicePipe, DateFormatPipe, InitialsPipe, LoadErrorComponent],
  templateUrl: './task-comments.component.html',
})
export class TaskCommentsComponent implements OnInit, OnDestroy {
  @Input() projectId!: string;
  @Input() taskId!: string;
  @Input() members: IProjectMember[] = [];

  @ViewChild('contentRef') contentRef!: ElementRef<HTMLTextAreaElement>;

  form: FormGroup;
  readonly submitting  = signal(false);
  readonly editingId   = signal<string | null>(null);
  readonly editContent = signal('');
  readonly saving      = signal(false);
  readonly editError   = signal('');
  readonly loadFailed  = signal(false);

  // @mention state
  readonly mentionQuery  = signal('');
  readonly mentionAnchor = signal(-1);
  readonly mentionOpen   = signal(false);
  readonly mentionIds    = signal<string[]>([]);

  readonly mentionMembers = computed(() => {
    if (!this.mentionOpen()) return [];
    const q = this.mentionQuery().toLowerCase();
    return this.members.filter((m) => m.user?.name?.toLowerCase().includes(q));
  });

  constructor(
    public  commentService: CommentService,
    public  auth:           AuthService,
    private fb:             FormBuilder,
    private confirm:        ConfirmDialogService,
    private taskService:    TaskService,
    private toast:          ToastService,
  ) {
    this.form = this.fb.group({
      content: ['', [Validators.required, Validators.minLength(1)]],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loadFailed.set(false);
    // A task deleted meanwhile (or one that is not part of this project) answers 404: show no comments.
    // Any other failure says so, with a way to retry.
    this.commentService.loadByTask(this.projectId, this.taskId).subscribe({
      error: (err: HttpErrorResponse) => {
        this.commentService.clear();
        if (err.status !== 404) this.loadFailed.set(true);
      },
    });
  }

  ngOnDestroy(): void {
    this.commentService.clear();
  }

  handleInput(e: Event): void {
    const ta  = e.target as HTMLTextAreaElement;
    const val = ta.value;
    const pos = ta.selectionStart ?? val.length;
    const textBeforeCursor = val.slice(0, pos);
    const match = textBeforeCursor.match(/@(\w*)$/);

    if (match) {
      this.mentionQuery.set(match[1]);
      this.mentionAnchor.set(pos - match[0].length);
      this.mentionOpen.set(true);
    } else {
      this.mentionOpen.set(false);
    }
  }

  selectMention(member: IProjectMember): void {
    const ta  = this.contentRef.nativeElement;
    const val = this.form.get('content')!.value as string;
    const anchor = this.mentionAnchor();
    const pos    = ta.selectionStart ?? val.length;

    const before = val.slice(0, anchor);
    const after  = val.slice(pos);
    const newVal = `${before}@${member.user!.name} ${after}`;

    this.form.get('content')!.setValue(newVal);
    this.mentionOpen.set(false);
    this.mentionIds.update((ids) => [...new Set([...ids, member.userId])]);

    setTimeout(() => {
      const newPos = (before + '@' + member.user!.name + ' ').length;
      ta.focus();
      ta.setSelectionRange(newPos, newPos);
    });
  }

  closeMention(): void { this.mentionOpen.set(false); }

  submit(): void {
    if (this.form.invalid) return;
    this.submitting.set(true);

    this.commentService.create(this.projectId, this.taskId, {
      content:    this.form.value.content,
      mentionIds: this.mentionIds(),
    }).subscribe({
      next: () => {
        this.form.reset();
        this.mentionIds.set([]);
        this.submitting.set(false);
        this.updateCardCount();
      },
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        this.report(err, 'No se pudo publicar el comentario.');
      },
    });
  }

  /** The card on the board shows how many comments the task has; commenting does not reload the task. */
  private updateCardCount(): void {
    this.taskService.updateFromSocket({ id: this.taskId, _count: { comments: this.commentService.comments().length } });
  }

  /**
   * A message in Spanish for a failed comment request (the API's own messages are in English), or null when
   * the error interceptor already reported it (no connection, a server failure).
   */
  private failMessage(err: HttpErrorResponse, fallback: string): string | null {
    if (isReportedGlobally(err)) return null;
    if (err.status === 403) return 'No tienes permiso para modificar este comentario.';
    if (err.status === 404) return 'Este comentario ya no existe.';
    return fallback;
  }

  private report(err: HttpErrorResponse, fallback: string): void {
    const message = this.failMessage(err, fallback);
    if (message) this.toast.error(message);
  }

  isOwn(comment: IComment): boolean {
    return comment.authorId === this.auth.currentUser()?.id;
  }

  /** The author deletes their own; ADMIN and OWNER can also delete anyone's (moderation), but not edit it. */
  canDelete(comment: IComment): boolean {
    const role = this.members.find((m) => m.userId === this.auth.currentUser()?.id)?.role;
    return this.isOwn(comment) || can(role, 'comment.deleteAny');
  }

  startEdit(comment: IComment): void {
    this.editingId.set(comment.id);
    this.editContent.set(comment.content);
  }

  cancelEdit(): void {
    this.editingId.set(null);
    this.editContent.set('');
    this.editError.set('');
  }

  saveEdit(comment: IComment): void {
    const content = this.editContent().trim();
    if (!content || content === comment.content) { this.cancelEdit(); return; }
    this.saving.set(true);
    this.editError.set('');
    this.commentService.update(this.projectId, this.taskId, comment.id, { content }).subscribe({
      next: () => { this.saving.set(false); this.cancelEdit(); },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        if (err.status === 404) {
          // Deleted meanwhile (from another tab, for instance): show the list as it is now.
          this.toast.error('Este comentario ya no existe.');
          this.cancelEdit();
          this.commentService.loadByTask(this.projectId, this.taskId).subscribe({ next: () => this.updateCardCount(), error: () => undefined });
          return;
        }
        // Keep the editor open with the text, so it can be saved again.
        this.editError.set(this.failMessage(err, 'No se pudo guardar el cambio. Inténtalo de nuevo.') ?? '');
      },
    });
  }

  async delete(commentId: string): Promise<void> {
    const confirmed = await this.confirm.confirm({
      title:        'Eliminar comentario',
      message:      '¿Eliminar este comentario?',
      confirmLabel: 'Eliminar',
    });
    if (!confirmed) return;
    this.commentService.delete(this.projectId, this.taskId, commentId).subscribe({
      next:  () => this.updateCardCount(),
      error: (err: HttpErrorResponse) => this.report(err, 'No se pudo eliminar el comentario.'),
    });
  }
}
