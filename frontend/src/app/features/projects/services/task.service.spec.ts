import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TaskService } from './task.service';
import { ITask } from '../../../shared/interfaces/task.interface';

const URL = '/api/v1/projects/p1/tasks';
const task = (id: string, status: ITask['status'] = 'TODO') => ({ id, title: id, status, position: 0 }) as ITask;

describe('TaskService', () => {
  let service: TaskService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(TaskService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('sends only the filters that are set', () => {
    service.loadByProject('p1', { status: 'TODO', search: '' }).subscribe();

    const req = backend.expectOne((r) => r.url === URL);
    expect(req.request.params.keys()).toEqual(['status']);
    req.flush({ success: true, message: 'ok', data: [task('t1')] });

    expect(service.tasks().map((t) => t.id)).toEqual(['t1']);
    expect(service.loading()).toBe(false);
  });

  it('marks the board as failed, and stops loading, when it cannot load', () => {
    service.loadByProject('p1').subscribe();
    expect(service.loading()).toBe(true);

    backend.expectOne(URL).flush(null, { status: 500, statusText: 'Error' });

    expect(service.loadError()).toBe(true);
    expect(service.loading()).toBe(false);
  });

  it('keeps the board in step with what the API saved', () => {
    service.tasks.set([task('t1'), task('t2')]);

    service.update('p1', 't2', { status: 'DONE' }).subscribe();
    backend.expectOne(`${URL}/t2`).flush({ success: true, message: 'ok', data: task('t2', 'DONE') });
    service.delete('p1', 't1').subscribe();
    backend.expectOne(`${URL}/t1`).flush(null);

    expect(service.tasks()).toEqual([task('t2', 'DONE')]);
  });
});
