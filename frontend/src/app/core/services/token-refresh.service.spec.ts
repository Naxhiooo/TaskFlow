import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SessionExpiredError, TokenRefreshService } from './token-refresh.service';
import { StorageService } from './storage.service';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const RENEWED = { success: true, message: 'Tokens refreshed', data: { accessToken: 'nuevo', refreshToken: 'refresh-2' } };

describe('TokenRefreshService', () => {
  let tokens: { access: string | null; refresh: string | null };
  const storage = {
    getAccessToken:  () => tokens.access,
    getRefreshToken: () => tokens.refresh,
    setTokens: vi.fn((access: string, refresh: string) => { tokens = { access, refresh }; }),
  };
  let service: TokenRefreshService;
  let backend: HttpTestingController;

  beforeEach(() => {
    vi.clearAllMocks();
    tokens = { access: 'vencido', refresh: 'refresh-1' };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: StorageService, useValue: storage }],
    });
    service = TestBed.inject(TokenRefreshService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('shares one renewal among the requests refused with the same token', async () => {
    const first  = service.freshToken('vencido');
    const second = service.freshToken('vencido');
    await tick();

    const renewal = backend.expectOne('/api/v1/auth/refresh');
    expect(renewal.request.body).toEqual({ refreshToken: 'refresh-1' });
    renewal.flush(RENEWED);

    await expect(Promise.all([first, second])).resolves.toEqual(['nuevo', 'nuevo']);
    expect(storage.setTokens).toHaveBeenCalledWith('nuevo', 'refresh-2');
  });

  it('uses the token that was already renewed, without asking again', async () => {
    tokens.access = 'nuevo';

    await expect(service.freshToken('vencido')).resolves.toBe('nuevo');
    backend.expectNone('/api/v1/auth/refresh');
  });

  it('ends the session when the API refuses the renewal', async () => {
    const expired = vi.fn();
    service.expired.subscribe(expired);

    const result = service.freshToken('vencido');
    await tick();
    backend.expectOne('/api/v1/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });

    await expect(result).rejects.toBeInstanceOf(SessionExpiredError);
    expect(expired).toHaveBeenCalled();
  });

  it('keeps the session through a lost connection', async () => {
    const expired = vi.fn();
    service.expired.subscribe(expired);

    const result = service.freshToken('vencido');
    await tick();
    backend.expectOne('/api/v1/auth/refresh').error(new ProgressEvent('error'));

    await expect(result).rejects.toMatchObject({ status: 0 });
    expect(expired).not.toHaveBeenCalled();
  });

  it('fails at once when the user signed out meanwhile', async () => {
    tokens.access = null;

    await expect(service.freshToken('vencido')).rejects.toBeInstanceOf(SessionExpiredError);
  });
});
