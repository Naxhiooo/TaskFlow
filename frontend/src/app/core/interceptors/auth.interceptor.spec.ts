import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { StorageService } from '../services/storage.service';
import { SessionExpiredError, TokenRefreshService } from '../services/token-refresh.service';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const UNAUTHORIZED = { status: 401, statusText: 'Unauthorized' };

describe('authInterceptor', () => {
  const storage   = { getAccessToken: vi.fn() };
  const refresher = { freshToken: vi.fn() };
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: StorageService, useValue: storage },
        { provide: TokenRefreshService, useValue: refresher },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('sends the access token to the API, and nowhere else', () => {
    storage.getAccessToken.mockReturnValue('access-1');

    http.get('/api/v1/projects').subscribe();
    http.get('https://otro.sitio/datos').subscribe();

    const api = backend.expectOne('/api/v1/projects');
    const other = backend.expectOne('https://otro.sitio/datos');
    expect(api.request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(other.request.headers.has('Authorization')).toBe(false);
    api.flush({});
    other.flush({});
  });

  it('renews an expired token once and repeats the request with the new one', async () => {
    storage.getAccessToken.mockReturnValue('vencido');
    refresher.freshToken.mockResolvedValue('nuevo');

    const result = firstValueFrom(http.get('/api/v1/projects'));
    backend.expectOne('/api/v1/projects').flush(null, UNAUTHORIZED);
    await tick();
    const retry = backend.expectOne('/api/v1/projects');
    retry.flush({ ok: true });

    await expect(result).resolves.toEqual({ ok: true });
    expect(retry.request.headers.get('Authorization')).toBe('Bearer nuevo');
    expect(refresher.freshToken).toHaveBeenCalledWith('vencido');
  });

  it('does not renew after a 401 from signing in: there, the credentials were wrong', async () => {
    storage.getAccessToken.mockReturnValue('access-1');

    const result = firstValueFrom(http.post('/api/v1/auth/login', {}));
    backend.expectOne('/api/v1/auth/login').flush(null, UNAUTHORIZED);

    await expect(result).rejects.toMatchObject({ status: 401 });
    expect(refresher.freshToken).not.toHaveBeenCalled();
  });

  it('does not renew without a token', async () => {
    storage.getAccessToken.mockReturnValue(null);

    const result = firstValueFrom(http.get('/api/v1/projects'));
    backend.expectOne('/api/v1/projects').flush(null, UNAUTHORIZED);

    await expect(result).rejects.toMatchObject({ status: 401 });
    expect(refresher.freshToken).not.toHaveBeenCalled();
  });

  it('lets the 401 through when the session cannot be renewed', async () => {
    storage.getAccessToken.mockReturnValue('vencido');
    refresher.freshToken.mockRejectedValue(new SessionExpiredError());

    const result = firstValueFrom(http.get('/api/v1/projects'));
    backend.expectOne('/api/v1/projects').flush(null, UNAUTHORIZED);

    await expect(result).rejects.toMatchObject({ status: 401 });
  });
});
