import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  const setUp = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    return { service: TestBed.inject(NotificationService), http: TestBed.inject(HttpTestingController) };
  };
  const firstPage = (http: HttpTestingController) => http.expectOne((req) => req.url.endsWith('/notifications?page=1'));

  it('is loaded once the first page arrives, which it shows', () => {
    const { service, http } = setUp();
    service.load().subscribe();
    expect(service.loaded()).toBe(false);

    firstPage(http).flush({ success: true, data: { items: [{ id: 'n1', read: false }], total: 1, hasMore: false } });
    expect(service.loaded()).toBe(true);
    expect(service.notifications().map((n) => n.id)).toEqual(['n1']);
  });

  it('is loaded too when the first page fails, so the bell does not wait for ever', () => {
    const { service, http } = setUp();
    service.load().subscribe({ error: () => undefined });

    firstPage(http).flush(null, { status: 500, statusText: 'Server Error' });
    expect(service.loaded()).toBe(true);
    expect(service.notifications()).toEqual([]);
  });
});
