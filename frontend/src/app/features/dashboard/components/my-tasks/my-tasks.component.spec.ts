import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { MyTasksComponent, groupByDue } from './my-tasks.component';
import { TaskService } from '../../../projects/services/task.service';
import { IMyTask } from '../../../../shared/interfaces/task.interface';

const task = (id: string, dueDate: string | null = null) => ({
  id, title: id, status: 'TODO', priority: 'MEDIUM', dueDate: dueDate && `${dueDate}T00:00:00.000Z`,
  projectId: 'p1', updatedAt: '2026-12-01T10:00:00.000Z', project: { id: 'p1', name: 'Web' },
}) as IMyTask;
const ids = (tasks: IMyTask[]) => tasks.map((t) => t.id);

describe('groupByDue', () => {
  it('splits the tasks into overdue, today, the next 7 days and without a date, and counts the later ones', () => {
    const groups = groupByDue([
      task('ayer', '2026-11-30'), task('hoy', '2026-12-01'), task('mañana', '2026-12-02'),
      task('en-7-dias', '2026-12-08'), task('en-8-dias', '2026-12-09'), task('sin-fecha'),
    ], '2026-12-01');

    expect(ids(groups.overdue)).toEqual(['ayer']);
    expect(ids(groups.today)).toEqual(['hoy']);
    expect(ids(groups.soon)).toEqual(['mañana', 'en-7-dias']);
    expect(ids(groups.noDate)).toEqual(['sin-fecha']);
    expect(groups.later).toBe(1);
  });
});

describe('MyTasksComponent', () => {
  const loadMine = vi.fn();

  const render = () => {
    TestBed.configureTestingModule({
      imports: [MyTasksComponent],
      providers: [provideRouter([]), { provide: TaskService, useValue: { loadMine } }],
    });
    const fixture = TestBed.createComponent(MyTasksComponent);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => vi.clearAllMocks());

  it('links each task to its modal on the project\'s page', () => {
    loadMine.mockReturnValue(of([task('sin-fecha')]));

    const link: HTMLAnchorElement = render().nativeElement.querySelector('a.my-task');

    expect(link.getAttribute('href')).toBe('/projects/p1?task=sin-fecha');
    expect(link.textContent).toContain('Web');
  });

  it('says so when there is nothing assigned, and offers to retry when loading fails', () => {
    loadMine.mockReturnValue(of([]));
    expect(render().nativeElement.textContent).toContain('No tienes tareas pendientes asignadas');

    TestBed.resetTestingModule();
    loadMine.mockReturnValue(throwError(() => new Error('offline')));
    expect(render().nativeElement.textContent).toContain('No se pudieron cargar tus tareas');
  });
});
