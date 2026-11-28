import { Component, Input, OnInit, OnDestroy, signal, computed, ViewChild, ElementRef } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { SlicePipe } from '@angular/common';
import { CommentService } from '../../services/comment.service';
import { AuthService } from '../../../auth/services/auth.service';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { IComment } from '../../../../shared/interfaces/comment.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';

@Component({
  selector: 'app-task-comments',
  standalone: true,
  imports: [ReactiveFormsModule, SlicePipe, DateFormatPipe, InitialsPipe],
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
  ) {
    this.form = this.fb.group({
      content: ['', [Validators.required, Validators.minLength(1)]],
    });
  }

  ngOnInit(): void {
    // A task deleted meanwhile (or one that is not part of this project) answers 404: show no comments.
    this.commentService.loadByTask(this.projectId, this.taskId).subscribe({
      error: () => this.commentService.clear(),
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
      },
      error: () => this.submitting.set(false),
    });
  }

  isOwn(comment: IComment): boolean {
    return comment.authorId === this.auth.currentUser()?.id;
  }

  startEdit(comment: IComment): void {
    this.editingId.set(comment.id);
    this.editContent.set(comment.content);
  }

  cancelEdit(): void {
    this.editingId.set(null);
    this.editContent.set('');
  }

  saveEdit(comment: IComment): void {
    const content = this.editContent().trim();
    if (!content || content === comment.content) { this.cancelEdit(); return; }
    this.saving.set(true);
    this.commentService.update(this.projectId, this.taskId, comment.id, { content }).subscribe({
      next: () => { this.saving.set(false); this.cancelEdit(); },
      error: () => this.saving.set(false),
    });
  }

  async delete(commentId: string): Promise<void> {
    const confirmed = await this.confirm.confirm({
      title:        'Eliminar comentario',
      message:      '¿Eliminar este comentario?',
      confirmLabel: 'Eliminar',
    });
    if (!confirmed) return;
    this.commentService.delete(this.projectId, this.taskId, commentId).subscribe();
  }
}
