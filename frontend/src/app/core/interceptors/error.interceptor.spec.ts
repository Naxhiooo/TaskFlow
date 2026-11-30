import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { errorInterceptor, inlineErrors } from './error.interceptor';
import { ToastService } from '../services/toast.service';

describe('errorInterceptor', () => {
  const toast = { error: vi.fn() };
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: ToastService, useValue: toast },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('reports a lost connection for every view', async () => {
    const result = firstValueFrom(http.get('/api/v1/projects'));
    backend.expectOne('/api/v1/projects').error(new ProgressEvent('error'));

    await expect(result).rejects.toMatchObject({ status: 0 });
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^No hay conexión/));
  });

  it.each([
    [429, /^Demasiadas solicitudes/],
    [500, /^El servidor tuvo un problema/],
    [503, /^El servidor tuvo un problema/],
  ])('reports a %i for every view', async (status, message) => {
    const result = firstValueFrom(http.get('/api/v1/projects'));
    backend.expectOne('/api/v1/projects').flush(null, { status, statusText: 'Error' });

    await expect(result).rejects.toMatchObject({ status });
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(message));
  });

  it.each([[400], [403], [404], [409], [422]])('leaves a %i to the page that made the request', async (status) => {
    const result = firstValueFrom(http.get('/api/v1/projects'));
    backend.expectOne('/api/v1/projects').flush(null, { status, statusText: 'Error' });

    await expect(result).rejects.toMatchObject({ status });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('stays quiet for the requests whose page shows every error itself', async () => {
    const result = firstValueFrom(http.post('/api/v1/auth/login', {}, { context: inlineErrors() }));
    backend.expectOne('/api/v1/auth/login').flush(null, { status: 500, statusText: 'Error' });

    await expect(result).rejects.toMatchObject({ status: 500 });
    expect(toast.error).not.toHaveBeenCalled();
  });
});
