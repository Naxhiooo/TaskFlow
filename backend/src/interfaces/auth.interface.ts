import { IUserPublic } from './user.interface';

export interface ILoginDto {
  email: string;
  password: string;
}

export interface IAuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface IAuthResponse {
  user: IUserPublic;
  tokens: IAuthTokens;
}

export interface IJwtPayload {
  sub: string;
  email: string;
  /** The session: every token renewed from one sign-in keeps it. Tokens issued before it existed lack it. */
  sid?: string;
  iat?: number;
  exp?: number;
}

export interface IRefreshTokenDto {
  refreshToken: string;
}
