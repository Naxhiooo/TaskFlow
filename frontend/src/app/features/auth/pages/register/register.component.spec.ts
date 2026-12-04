import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { RegisterComponent } from './register.component';
import { AuthService } from '../../services/auth.service';

describe('RegisterComponent through an invitation', () => {
  const auth = { previewInvitation: vi.fn(), register: vi.fn(() => of({})) };
  const router = { navigate: vi.fn() };

  const open = (fragment: string | null) => {
    TestBed.configureTestingModule({
      imports: [RegisterComponent],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { snapshot: { fragment } } },
      ],
    });
    TestBed.overrideComponent(RegisterComponent, { set: { template: '', imports: [] } });
    const page = TestBed.createComponent(RegisterComponent).componentInstance;
    page.ngOnInit();
    return page;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('takes the invited address, and registers with the invitation', () => {
    auth.previewInvitation.mockReturnValue(of({ email: 'nueva@test.dev', projectName: 'Web', role: 'MEMBER', expired: false }));
    const page = open('invitation=tok123');

    expect(auth.previewInvitation).toHaveBeenCalledWith('tok123');
    expect(page.invitation()?.projectName).toBe('Web');
    expect(page.form.get('email')!.disabled).toBe(true);

    page.form.patchValue({ name: 'Nueva', password: 'Propia1234' });
    page.submit();

    expect(auth.register).toHaveBeenCalledWith({ name: 'Nueva', email: 'nueva@test.dev', password: 'Propia1234', invitationToken: 'tok123' });
  });

  it('registers as usual, and says why, when the invitation expired or is no longer valid', () => {
    auth.previewInvitation.mockReturnValue(of({ email: 'nueva@test.dev', projectName: 'Web', role: 'MEMBER', expired: true }));
    const expired = open('invitation=tok123');
    expect(expired.invitationError()).toContain('venció');
    expect(expired.form.get('email')!.enabled).toBe(true);

    TestBed.resetTestingModule();
    auth.previewInvitation.mockReturnValue(throwError(() => new Error('404')));
    const invalid = open('invitation=tok123');
    invalid.form.setValue({ name: 'Nueva', email: 'otra@test.dev', password: 'Propia1234' });
    invalid.submit();

    expect(invalid.invitationError()).toContain('ya no es válida');
    expect(auth.register).toHaveBeenCalledWith({ name: 'Nueva', email: 'otra@test.dev', password: 'Propia1234' });
  });

  it('sends someone who already has an account to sign in, and back to the invitation', () => {
    auth.previewInvitation.mockReturnValue(of({ email: 'nueva@test.dev', projectName: 'Web', role: 'MEMBER', expired: false }));
    const page = open('invitation=tok123');

    page.signInInstead();

    expect(sessionStorage.getItem('returnUrl')).toBe('/projects/join?token=tok123');
    expect(router.navigate).toHaveBeenCalledWith(['/auth/login']);
  });

  it('asks nothing without an invitation', () => {
    open(null);

    expect(auth.previewInvitation).not.toHaveBeenCalled();
  });
});
