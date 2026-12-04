import { IUser } from './user.interface';

export interface ILoginRequest {
  email: string;
  password: string;
}

export interface IRegisterRequest {
  name: string;
  email: string;
  password: string;
  /** The invitation that brought them: verifying the address accepts it. */
  invitationToken?: string;
}

export interface IAuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface IAuthResponse {
  user: IUser;
  tokens: IAuthTokens;
  /** Verifying through an invitation joined this project. */
  projectId?: string;
}

/** What an invitation link shows before signing up. */
export interface IInvitationPreview {
  email:       string;
  projectName: string;
  role:        'ADMIN' | 'MEMBER';
  expired:     boolean;
}
