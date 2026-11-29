export interface IUser {
  id:        string;
  name:      string;
  email:     string;
  avatarUrl: string | null;
  provider:  'LOCAL' | 'GOOGLE' | 'GITHUB';
  /** A local account linked to Google or GitHub keeps its password. */
  hasPassword?: boolean;
  createdAt: string;
}
