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

  it('keeps a single copy of a task created here, whichever arrives first: the answer or the event', () => {
    const created = { ...task('t1'), updatedAt: '2026-12-01T10:00:00.000Z' };

    service.addFromSocket(created);
    service.create('p1', { title: 't1' }).subscribe();
    backend.expectOne(URL).flush({ success: true, message: 'ok', data: created });
    service.addFromSocket(created);

    expect(service.tasks()).toEqual([created]);
  });

  it('keeps the newest version of a task when an older one arrives late', () => {
    const at = (status: ITask['status'], second: number) => ({ ...task('t1', status), updatedAt: `2026-12-01T10:00:0${second}.000Z` });
    service.tasks.set([at('TODO', 0)]);

    service.update('p1', 't1', { status: 'IN_PROGRESS' }).subscribe();
    // Someone else's later change arrives before the answer to this one.
    service.updateFromSocket(at('DONE', 5));
    backend.expectOne(`${URL}/t1`).flush({ success: true, message: 'ok', data: at('IN_PROGRESS', 2) });

    expect(service.tasks()).toEqual([at('DONE', 5)]);
  });

  it('applies a change without a version at once: a card moved here before it is saved', () => {
    service.tasks.set([{ ...task('t1'), updatedAt: '2026-12-01T10:00:00.000Z' }]);

    service.updateFromSocket({ id: 't1', status: 'DONE', position: 3 });

    expect(service.tasks()[0]).toMatchObject({ status: 'DONE', position: 3 });
  });

  it('puts cards in new places, whatever their version, and leaves the rest as they are', () => {
    service.tasks.set([{ ...task('t1'), updatedAt: '2026-12-01T10:00:00.000Z' }, task('t2'), task('t3', 'DONE')]);

    service.applyPlaces([{ id: 't1', position: 2 }, { id: 't2', status: 'DONE', position: 0 }, { id: 'gone', position: 1 }]);

    expect(service.tasks().map(({ id, status, position }) => `${id}:${status}:${position}`))
      .toEqual(['t1:TODO:2', 't2:DONE:0', 't3:DONE:0']);
    expect(service.tasks()[0].updatedAt).toBe('2026-12-01T10:00:00.000Z');
  });

  it('does not bring back a task deleted while an answer about it was on its way', () => {
    service.tasks.set([task('t1')]);

    service.update('p1', 't1', { status: 'DONE' }).subscribe();
    service.removeFromSocket('t1');
    backend.expectOne(`${URL}/t1`).flush({ success: true, message: 'ok', data: task('t1', 'DONE') });

    expect(service.tasks()).toEqual([]);
  });

  it('puts a restored task back on the board, once', () => {
    service.loadByProject('p1').subscribe();
    backend.expectOne(URL).flush({ success: true, message: 'ok', data: [] });

    service.restore('p1', 't1').subscribe();
    const req = backend.expectOne(`${URL}/t1/restore`);
    expect(req.request.method).toBe('POST');
    // The socket event of the same restore may arrive first.
    service.addFromSocket(task('t1'));
    req.flush({ success: true, message: 'ok', data: task('t1') });

    expect(service.tasks().map((t) => t.id)).toEqual(['t1']);
  });

  it('reads the board again without showing it as loading, and drops an answer for a board no longer shown', () => {
    service.loadByProject('p1').subscribe();
    backend.expectOne(URL).flush({ success: true, message: 'ok', data: [task('t1')] });

    service.refresh('p1').subscribe();
    expect(service.loading()).toBe(false);
    backend.expectOne(URL).flush({ success: true, message: 'ok', data: [task('t1'), task('t2')] });
    expect(service.tasks().map((t) => t.id)).toEqual(['t1', 't2']);

    // The user opens another project before the answer arrives.
    service.refresh('p1').subscribe();
    service.loadByProject('p2').subscribe();
    backend.expectOne(URL).flush({ success: true, message: 'ok', data: [task('t1')] });
    backend.expectOne('/api/v1/projects/p2/tasks').flush({ success: true, message: 'ok', data: [task('t5')] });

    expect(service.tasks().map((t) => t.id)).toEqual(['t5']);
  });

  it('changes several tasks with one request, and puts what changed on the board', () => {
    service.loadByProject('p1').subscribe();
    backend.expectOne(URL).flush({ success: true, message: 'ok', data: [task('a'), task('b'), task('c')] });

    let answer: ITask[] = [];
    service.bulkUpdate('p1', ['a', 'b'], { status: 'DONE' }).subscribe((tasks) => (answer = tasks));
    const req = backend.expectOne(`${URL}/bulk`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ taskIds: ['a', 'b'], status: 'DONE' });
    // 'b' already was DONE: the API leaves it out of the answer.
    req.flush({ success: true, message: 'ok', data: [task('a', 'DONE')] });

    expect(answer.map((t) => t.id)).toEqual(['a']);
    expect(service.tasks().map((t) => [t.id, t.status])).toEqual([['a', 'DONE'], ['b', 'TODO'], ['c', 'TODO']]);
  });

  it('deletes several tasks with one request, and brings them back with another', () => {
    service.loadByProject('p1').subscribe();
    backend.expectOne(URL).flush({ success: true, message: 'ok', data: [task('a'), task('b'), task('c')] });

    service.bulkDelete('p1', ['a', 'c']).subscribe();
    const del = backend.expectOne(`${URL}/bulk`);
    expect(del.request.method).toBe('DELETE');
    expect(del.request.body).toEqual({ taskIds: ['a', 'c'] });
    del.flush({ success: true, message: 'ok', data: null });
    expect(service.tasks().map((t) => t.id)).toEqual(['b']);

    service.bulkRestore('p1', ['a', 'c']).subscribe();
    const restore = backend.expectOne(`${URL}/bulk/restore`);
    expect(restore.request.method).toBe('POST');
    expect(restore.request.body).toEqual({ taskIds: ['a', 'c'] });
    // The socket event of one of them may arrive first.
    service.addFromSocket(task('a'));
    restore.flush({ success: true, message: 'ok', data: [task('a'), task('c')] });

    expect(service.tasks().map((t) => t.id).sort()).toEqual(['a', 'b', 'c']);
  });
});
