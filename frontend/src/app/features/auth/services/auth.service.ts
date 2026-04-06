import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { StorageService } from '../../../core/services/storage.service';
import { ILoginRequest, IRegisterRequest, IAuthResponse } from '../../../shared/interfaces/auth.interface';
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
  ) {}

  register(dto: IRegisterRequest) {
    return this.http.post<IApiResponse<{ message: string }>>(`${this.url}/register`, dto);
  }

  verifyEmail(token: string) {
    return this.http.post<IApiResponse<IAuthResponse>>(`${this.url}/verify-email`, { token }).pipe(
      tap((res) => this.handleAuthResponse(res.data!))
    );
  }

  login(dto: ILoginRequest) {
    return this.http.post<IApiResponse<IAuthResponse>>(`${this.url}/login`, dto).pipe(
      tap((res) => this.handleAuthResponse(res.data!))
    );
  }

  logout() {
    const refreshToken = this.storage.getRefreshToken();
    this.http.post(`${this.url}/logout`, { refreshToken }).subscribe();
    this.storage.clearTokens();
    this.currentUser.set(null);
    this.router.navigate(['/auth/login']);
  }

  fetchMe() {
    return this.http.get<IApiResponse<IUser>>(`${this.url}/me`).pipe(
      tap((res) => this.currentUser.set(res.data ?? null))
    );
  }

  isAuthenticated(): boolean {
    return !!this.storage.getAccessToken();
  }

  private handleAuthResponse(data: IAuthResponse): void {
    this.storage.setTokens(data.tokens.accessToken, data.tokens.refreshToken);
    this.currentUser.set(data.user);
    const returnUrl = sessionStorage.getItem('returnUrl');
    sessionStorage.removeItem('returnUrl');
    this.router.navigateByUrl(returnUrl ?? '/dashboard');
  }
}
