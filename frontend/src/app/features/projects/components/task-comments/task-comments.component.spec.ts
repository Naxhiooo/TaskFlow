import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { TaskCommentsComponent } from './task-comments.component';
import { CommentService } from '../../services/comment.service';
import { TaskService } from '../../services/task.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';

const member = (userId: string, name: string) =>
  ({ userId, role: 'MEMBER', user: { id: userId, name, avatarUrl: null } }) as unknown as IProjectMember;

describe('TaskCommentsComponent: mentions', () => {
  const commentService = {
    comments: signal([]),
    loading: signal(false),
    loadByTask: vi.fn(() => of(undefined)),
    create: vi.fn(() => of({})),
    clear: vi.fn(),
  };
  let fixture: ComponentFixture<TaskCommentsComponent>;
  let box: HTMLTextAreaElement;

  /** Types at the end of the comment box, as the user would. */
  const type = (text: string) => {
    box.value += text;
    box.setSelectionRange(box.value.length, box.value.length);
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const press = (key: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    box.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const options = () => [...fixture.nativeElement.querySelectorAll('[role="option"]')] as HTMLElement[];

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [TaskCommentsComponent],
      providers: [
        { provide: CommentService, useValue: commentService },
        { provide: TaskService, useValue: { updateFromSocket: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn() } },
        { provide: AuthService, useValue: { currentUser: () => ({ id: 'me', name: 'Yo' }) } },
        { provide: ConfirmDialogService, useValue: { confirm: vi.fn() } },
      ],
    });
    fixture = TestBed.createComponent(TaskCommentsComponent);
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('taskId', 't1');
    fixture.componentRef.setInput('members', [member('u-ana', 'Ana López'), member('u-jose', 'José Pérez'), member('u-anabel', 'Anabel')]);
    fixture.detectChanges();
    box = fixture.nativeElement.querySelector('textarea');
  });

  it('suggests the members whose name follows the @, accents aside, in a list the comment box drives', () => {
    type('Hola @jos');

    // Each option: the avatar (hidden from screen readers) and the name.
    expect(options().map((option) => option.lastElementChild?.textContent?.trim())).toEqual(['José Pérez']);
    expect(box.getAttribute('aria-controls')).toBe('mention-options');
    expect(box.getAttribute('aria-activedescendant')).toBe('mention-option-u-jose');
    expect(options()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('goes through the list with the arrows and inserts the chosen name with Enter', () => {
    type('@an');   // Ana López and Anabel

    press('ArrowDown');
    expect(box.getAttribute('aria-activedescendant')).toBe('mention-option-u-anabel');
    const enter = press('Enter');

    expect(enter.defaultPrevented).toBe(true);
    expect(box.value).toBe('@Anabel ');
    expect(options()).toHaveLength(0);
    expect(box.getAttribute('aria-activedescendant')).toBeNull();
  });

  it('closes the list with Escape, which then does not reach the task dialog', () => {
    const heard = vi.fn();
    document.addEventListener('keydown', heard);
    type('@an');

    press('Escape');

    expect(options()).toHaveLength(0);
    expect(heard).not.toHaveBeenCalled();
    document.removeEventListener('keydown', heard);
  });

  it('sends the mentions the text has when sent: not one picked and then deleted', () => {
    type('@an');
    press('Enter');                       // @Ana López
    box.value = 'Al final no';            // ...deleted
    box.dispatchEvent(new Event('input'));
    type(', gracias @José Pérez');

    fixture.componentInstance.submit();

    expect(commentService.create).toHaveBeenCalledWith('p1', 't1', {
      content: 'Al final no, gracias @José Pérez',
      mentionIds: ['u-jose'],
    });
  });
});

describe('TaskCommentsComponent: links', () => {
  it('shows the web addresses of a comment as links to another tab, and the rest just as it was written', () => {
    const comments = signal([{
      id: 'c1', taskId: 't1', authorId: 'u-ana', content: 'Mira https://example.com/doc.\nY <b>esto</b> no',
      createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', author: { id: 'u-ana', name: 'Ana', avatarUrl: null },
    }]);
    TestBed.configureTestingModule({
      imports: [TaskCommentsComponent],
      providers: [
        { provide: CommentService, useValue: { comments, loading: signal(false), loadByTask: vi.fn(() => of(undefined)), clear: vi.fn() } },
        { provide: TaskService, useValue: { updateFromSocket: vi.fn() } },
        { provide: ToastService, useValue: { error: vi.fn() } },
        { provide: AuthService, useValue: { currentUser: () => ({ id: 'me', name: 'Yo' }) } },
        { provide: ConfirmDialogService, useValue: { confirm: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(TaskCommentsComponent);
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('taskId', 't1');
    fixture.componentRef.setInput('members', []);
    fixture.detectChanges();

    const text = fixture.nativeElement.querySelector('.comment-content') as HTMLElement;
    const link = text.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://example.com/doc');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.textContent).toBe('https://example.com/doc (se abre en otra pestaña)');
    // What looks like markup in a comment stays text.
    expect(text.querySelector('b')).toBeNull();
    expect(text.textContent).toBe('Mira https://example.com/doc (se abre en otra pestaña).\nY <b>esto</b> no');
  });
});
