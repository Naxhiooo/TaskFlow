import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import { VerifyEmailComponent } from './verify-email.component';
import { AuthService } from '../../services/auth.service';

describe('VerifyEmailComponent', () => {
  const auth = { verifyEmail: vi.fn(() => of({})) };

  const open = (fragment: string | null) => {
    TestBed.configureTestingModule({
      imports: [VerifyEmailComponent],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParams: { token: 'verify-token' }, fragment } } },
      ],
    });
    TestBed.overrideComponent(VerifyEmailComponent, { set: { template: '', imports: [] } });
    const page = TestBed.createComponent(VerifyEmailComponent).componentInstance;
    page.ngOnInit();
    page.form.setValue({ password: 'Propia1234' });
    return page;
  };

  beforeEach(() => vi.clearAllMocks());

  it('passes on the invitation the link carries, so activating joins the project', () => {
    const page = open('invitation=tok123');

    page.submit();

    expect(page.joinsProject).toBe(true);
    expect(auth.verifyEmail).toHaveBeenCalledWith('verify-token', 'Propia1234', 'tok123');
  });

  it('verifies without one when the link has none', () => {
    open(null).submit();

    expect(auth.verifyEmail).toHaveBeenCalledWith('verify-token', 'Propia1234', undefined);
  });
});
