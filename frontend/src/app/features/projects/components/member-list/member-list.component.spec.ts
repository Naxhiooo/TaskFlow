import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { MemberListComponent } from './member-list.component';
import { ProjectService } from '../../services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { IProject, ProjectRole } from '../../../../shared/interfaces/project.interface';

const member = (userId: string, role: ProjectRole) =>
  ({ id: `m-${userId}`, projectId: 'p1', userId, role, joinedAt: '', user: { id: userId, name: userId, email: `${userId}@test.dev` } });

const project = {
  id: 'p1', name: 'Web', members: [member('ana', 'OWNER'), member('beto', 'ADMIN'), member('caro', 'MEMBER')],
  invitations: [
    { id: 'i1', email: 'x@test.dev', role: 'MEMBER', status: 'PENDING', expiresAt: '2099-01-01', createdAt: '' },
    { id: 'i2', email: 'y@test.dev', role: 'ADMIN', status: 'PENDING', expiresAt: '2099-01-01', createdAt: '' },
  ],
} as unknown as IProject;

describe('MemberListComponent', () => {
  const currentUser = signal<{ id: string } | null>(null);
  const projectService = {
    loadById: vi.fn(() => of(undefined)),
    inviteMember: vi.fn(() => of({ data: { emailSent: true } })),
    leave: vi.fn(() => of(null)),
    transferOwnership: vi.fn(() => of(null)),
  };
  const router = { navigate: vi.fn() };
  const confirm = { confirm: vi.fn(async () => true) };
  let list: MemberListComponent;

  const as = (userId: string) => {
    currentUser.set({ id: userId });
    list = TestBed.createComponent(MemberListComponent).componentInstance;
    list.project = project;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [MemberListComponent],
      providers: [
        { provide: ProjectService, useValue: projectService },
        { provide: AuthService, useValue: { currentUser } },
        { provide: ConfirmDialogService, useValue: confirm },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
        { provide: Router, useValue: router },
      ],
    });
    TestBed.overrideComponent(MemberListComponent, { set: { template: '' } });
  });

  it('lets the owner change roles, invite ADMINs and remove anyone but themselves', () => {
    as('ana');

    expect(list.canChangeRoles()).toBe(true);
    expect(list.canInviteAdmins()).toBe(true);
    expect(project.members!.map((m) => list.canRemove(m))).toEqual([false, true, true]);
    expect(project.invitations!.map((i) => list.canManageInvite(i))).toEqual([true, true]);
  });

  it('lets an ADMIN remove MEMBERs and manage their invitations, not those of ADMINs', () => {
    as('beto');

    expect(list.canChangeRoles()).toBe(false);
    expect(list.canInviteAdmins()).toBe(false);
    expect(project.members!.map((m) => list.canRemove(m))).toEqual([false, false, true]);
    expect(project.invitations!.map((i) => list.canManageInvite(i))).toEqual([true, false]);
  });

  it('lets a MEMBER manage nobody', () => {
    as('caro');

    expect(list.canManageMembers()).toBe(false);
    expect(project.members!.map((m) => list.canRemove(m))).toEqual([false, false, false]);
  });

  it('invites as MEMBER whatever the form says, unless the owner invites', () => {
    as('beto');
    list.inviteForm.setValue({ email: 'nueva@test.dev', role: 'ADMIN' });
    list.invite();
    expect(projectService.inviteMember).toHaveBeenLastCalledWith('p1', { email: 'nueva@test.dev', role: 'MEMBER' });

    as('ana');
    list.inviteForm.setValue({ email: 'nueva@test.dev', role: 'ADMIN' });
    list.invite();
    expect(projectService.inviteMember).toHaveBeenLastCalledWith('p1', { email: 'nueva@test.dev', role: 'ADMIN' });
  });

  it('leaves the project, after confirming, and goes back to the projects', async () => {
    as('caro');

    await list.leave();

    expect(projectService.leave).toHaveBeenCalledWith('p1');
    expect(router.navigate).toHaveBeenCalledWith(['/projects']);
  });

  it('hands the project over after confirming, and shows the members as they are now', async () => {
    as('ana');

    await list.transfer(project.members![2]);

    expect(projectService.transferOwnership).toHaveBeenCalledWith('p1', 'caro');
    expect(projectService.loadById).toHaveBeenCalledWith('p1');
  });
});
