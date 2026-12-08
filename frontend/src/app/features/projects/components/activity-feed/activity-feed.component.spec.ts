import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivityFeedComponent } from './activity-feed.component';
import { ToastService } from '../../../../core/services/toast.service';
import { IActivity } from '../../../../shared/interfaces/activity.interface';

const URL  = '/api/v1/projects/p1/activity';
const TASK = '33333333-3333-4333-8333-333333333333';

const entry = (_id: string, action: IActivity['action'], metadata: Record<string, unknown>): IActivity => ({
  _id, action, metadata, projectId: 'p1', userId: 'u1', entityId: TASK, entityType: 'task',
  createdAt: new Date().toISOString(), user: { name: 'Ana', avatarUrl: null },
});

describe('ActivityFeedComponent', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ActivityFeedComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ToastService, useValue: { error: vi.fn() } }],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  /** Opens a feed, answers its first page with `items`, and gives the request and what the feed shows. */
  const open = (entityId: string | undefined, items: IActivity[]) => {
    const fixture = TestBed.createComponent(ActivityFeedComponent);
    fixture.componentInstance.projectId = 'p1';
    fixture.componentInstance.entityId = entityId;
    fixture.detectChanges();
    const req = backend.expectOne((r) => r.url === URL);
    req.flush({ success: true, message: 'ok', data: { items, total: items.length, page: 1, pages: 1, limit: 20 } });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const rows = [...element.querySelectorAll('.af-item')].map((row) => row.textContent!.replace(/\s+/g, ' '));
    return { fixture, req, element, rows };
  };

  it('reads only the task\'s entries for its history, without the project\'s export', () => {
    const { req, element } = open(TASK, []);

    expect(req.request.params.get('entityId')).toBe(TASK);
    expect(element.querySelector('.af-toolbar')).toBeNull();
    expect(element.textContent).toContain('Los cambios y comentarios de esta tarea aparecerán aquí.');
  });

  it('reads the whole project, with its export, otherwise', () => {
    const { req, element } = open(undefined, []);

    expect(req.request.params.has('entityId')).toBe(false);
    expect(element.querySelector('.af-toolbar')).not.toBeNull();
  });

  it('keeps each feed\'s entries apart: a task\'s history does not replace the project\'s', () => {
    const project = open(undefined, [entry('a1', 'task.created', { title: 'Login' })]);
    const history = open(TASK, []);
    project.fixture.detectChanges();

    expect(project.element.querySelectorAll('.af-item')).toHaveLength(1);
    expect(history.element.querySelectorAll('.af-item')).toHaveLength(0);
  });

  it('shows the start of a comment, who was assigned or taken off, and the labels that changed', () => {
    const { element, rows } = open(TASK, [
      entry('a1', 'comment.created', { title: 'Login', commentId: 'c1', excerpt: 'Ya está listo' }),
      entry('a2', 'task.assigned', { title: 'Login', added: ['Beto'], removed: ['Caro'] }),
      entry('a3', 'task.updated', { title: 'Login', changes: { labels: { from: ['Bug'], to: ['Bug', 'Mejora'] } } }),
    ]);

    expect(element.querySelector('.af-quote')?.textContent).toBe('Ya está listo');
    expect(rows[0]).toContain('comentó en "Login"');
    expect(rows[1]).toContain('cambió los asignados de "Login"');
    expect(rows[1]).toContain('+ asignó a Beto');
    expect(rows[1]).toContain('− quitó a Caro');
    expect(rows[2]).toContain('cambió las etiquetas de "Login"');
    expect(rows[2]).toContain('+ añadió Mejora');
    expect(rows[2]).not.toContain('Bug');
  });

  it('shows the start of a new description, or that it was cleared', () => {
    const { element, rows } = open(TASK, [
      entry('a1', 'task.updated', { title: 'Login', changes: { description: { from: null, to: 'Pasos para reproducir' } } }),
      entry('a2', 'task.updated', { title: 'Login', changes: { description: { from: 'Algo', to: null } } }),
    ]);

    expect([...element.querySelectorAll('.af-quote')].map((q) => q.textContent)).toEqual(['Pasos para reproducir']);
    expect(rows[0]).toContain('actualizó la descripción de "Login"');
    expect(rows[1]).toContain('Sin descripción');
  });
});
