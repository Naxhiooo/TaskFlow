import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { map, tap, timeout } from 'rxjs';
import { StorageService } from '../../../core/services/storage.service';
import { SessionService } from '../../../core/services/session.service';
import { inlineErrors } from '../../../core/interceptors/error.interceptor';
import { ILoginRequest, IRegisterRequest, IAuthResponse, IAuthTokens, IInvitationPreview } from '../../../shared/interfaces/auth.interface';
import { IUser } from '../../../shared/interfaces/user.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly url = `${environment.apiUrl}/auth`;

  currentUser = signal<IUser | null>(null);

  constructor(
    private http:    HttpClient,
    private storage: StorageService,
    private router:  Router,
    private session: SessionService,
  ) {}

  // The sign-in forms show every error themselves (inlineErrors).
  register(dto: IRegisterRequest) {
    return this.http.post<IApiResponse<{ message: string }>>(`${this.url}/register`, dto, { context: inlineErrors() });
  }

  /** With the invitation that came in the link, verifying joins its project, which opens next. */
  verifyEmail(token: string, password: string, invitationToken?: string) {
    const body = { token, password, ...(invitationToken && { invitationToken }) };
    return this.http.post<IApiResponse<IAuthResponse>>(`${this.url}/verify-email`, body, { context: inlineErrors() }).pipe(
      tap((res) => this.handleAuthResponse(res.data!, res.data!.projectId ? `/projects/${res.data!.projectId}` : undefined))
    );
  }

  /** The project and address of an invitation link, before signing up (no session needed). */
  previewInvitation(token: string) {
    return this.http.post<IApiResponse<IInvitationPreview>>(`${environment.apiUrl}/invitations/preview`, { token }, { context: inlineErrors() }).pipe(
      map((res) => res.data!)
    );
  }

  // The recovery forms: the API answers the same whether or not the address has an account.
  resendVerification(email: string) {
    return this.http.post<IApiResponse<null>>(`${this.url}/resend-verification`, { email }, { context: inlineErrors() });
  }

  forgotPassword(email: string) {
    return this.http.post<IApiResponse<null>>(`${this.url}/forgot-password`, { email }, { context: inlineErrors() });
  }

  resetPassword(token: string, password: string) {
    return this.http.post<IApiResponse<null>>(`${this.url}/reset-password`, { token, password }, { context: inlineErrors() });
  }

  login(dto: ILoginRequest) {
    return this.http.post<IApiResponse<IAuthResponse>>(`${this.url}/login`, dto, { context: inlineErrors() }).pipe(
      tap((res) => this.handleAuthResponse(res.data!))
    );
  }

  /** Logs out here and in the API (which closes this session's sockets), then reloads on the login page. */
  logout(): void {
    const refreshToken = this.storage.getRefreshToken();
    const leave = () => this.session.end('logout');
    if (!refreshToken) return leave();
    // Leaving reloads the page, which would cancel the request: wait for it, but not for long.
    this.http.post(`${this.url}/logout`, { refreshToken }, { context: inlineErrors() })
      .pipe(timeout(3000))
      .subscribe({ next: leave, error: leave });
  }

  /** Exchanges a refresh token for a new pair; the one sent stops working. */
  refreshTokens(refreshToken: string) {
    return this.http.post<IApiResponse<IAuthTokens>>(`${this.url}/refresh`, { refreshToken }).pipe(
      map((res) => res.data!)
    );
  }

  fetchMe() {
    return this.http.get<IApiResponse<IUser>>(`${this.url}/me`).pipe(
      tap((res) => this.currentUser.set(res.data ?? null))
    );
  }

  isAuthenticated(): boolean {
    return !!this.storage.getAccessToken();
  }

  /** `landing`: where this sign-in must lead (a project just joined), before any page the user was sent from. */
  private handleAuthResponse(data: IAuthResponse, landing?: string): void {
    this.storage.setTokens(data.tokens.accessToken, data.tokens.refreshToken);
    this.currentUser.set(data.user);
    this.session.start();
    const returnUrl = sessionStorage.getItem('returnUrl');
    sessionStorage.removeItem('returnUrl');
    this.router.navigateByUrl(landing ?? returnUrl ?? '/dashboard');
  }
}
