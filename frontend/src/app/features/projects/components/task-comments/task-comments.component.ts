import { Component, Input, OnInit, OnDestroy, signal, computed, ViewChild, ElementRef, ChangeDetectionStrategy } from '@angular/core';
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
import { LinkifyPipe } from '../../../../shared/pipes/linkify.pipe';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { IComment } from '../../../../shared/interfaces/comment.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { can } from '../../../../shared/utils/permissions';
import { mentionAt, mentionedIn, membersMatching } from '../../utils/mentions';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-task-comments',
  standalone: true,
  imports: [ReactiveFormsModule, SlicePipe, DateFormatPipe, InitialsPipe, LinkifyPipe, LoadErrorComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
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

  // @mention: the @ being typed and the members whose name matches what follows it. The list works from the
  // comment box, as a combobox's does: arrows choose (aria-activedescendant), Enter or Tab insert, Escape closes.
  readonly mention       = signal<{ query: string; start: number } | null>(null);
  readonly mentionActive = signal(0);

  readonly mentionMembers = computed(() => {
    const mention = this.mention();
    return mention ? membersMatching(this.members, mention.query) : [];
  });

  readonly activeMentionId = computed(() => {
    const member = this.mentionMembers()[this.mentionActive()];
    return member ? this.mentionOptionId(member) : null;
  });

  /** What a screen reader hears when the list opens or changes. */
  readonly mentionStatus = computed(() => {
    const count = this.mentionMembers().length;
    if (!count) return '';
    return `${count} ${count === 1 ? 'persona' : 'personas'} para mencionar: flechas para elegir, Enter para insertar.`;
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

  mentionOptionId(member: IProjectMember): string {
    return `mention-option-${member.userId}`;
  }

  /** Typing, or moving the caret with a click, opens, narrows or closes the list. */
  handleInput(e: Event): void {
    const ta = e.target as HTMLTextAreaElement;
    this.mention.set(mentionAt(ta.value, ta.selectionStart ?? ta.value.length));
    this.mentionActive.set(0);
  }

  onMentionKeydown(e: KeyboardEvent): void {
    const options = this.mentionMembers();
    if (!options.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = (this.mentionActive() + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      this.mentionActive.set(next);
      document.getElementById(this.mentionOptionId(options[next]))?.scrollIntoView?.({ block: 'nearest' });
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      this.selectMention(options[this.mentionActive()] ?? options[0]);
    } else if (e.key === 'Escape') {
      this.closeMention();
      e.stopPropagation();   // closes the list, not the task's dialog
    } else {
      return;
    }
    e.preventDefault();
  }

  /** Puts "@Name " in place of the @ being typed, and the caret after it. */
  selectMention(member: IProjectMember): void {
    const ta    = this.contentRef.nativeElement;
    const value = (this.form.get('content')!.value as string | null) ?? '';
    const caret = ta.selectionStart ?? value.length;
    const typed = mentionAt(value, caret);
    this.closeMention();
    if (!typed || !member.user) return;   // the caret moved away from it

    const inserted = `@${member.user.name} `;
    this.form.get('content')!.setValue(value.slice(0, typed.start) + inserted + value.slice(caret));
    const after = typed.start + inserted.length;
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(after, after);
    });
  }

  closeMention(): void {
    this.mention.set(null);
  }

  submit(): void {
    if (this.form.invalid) return;
    this.submitting.set(true);

    // The mentions are read from the text as it is sent: one picked and then deleted is not sent.
    const content: string = this.form.value.content;
    this.closeMention();
    this.commentService.create(this.projectId, this.taskId, {
      content,
      mentionIds: mentionedIn(content, this.members),
    }).subscribe({
      next: () => {
        this.form.reset();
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
