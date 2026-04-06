export interface IUser {
  id:        string;
  name:      string;
  email:     string;
  avatarUrl: string | null;
  provider:  'LOCAL' | 'GOOGLE' | 'GITHUB';
  createdAt: string;
}
