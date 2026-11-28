export interface IUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserPublic {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  provider?: 'LOCAL' | 'GOOGLE' | 'GITHUB';
  createdAt: Date;
}

export interface ICreateUserDto {
  name: string;
  email: string;
  password: string;
}

export interface IUpdateUserDto {
  name?: string;
  avatarUrl?: string;
}
