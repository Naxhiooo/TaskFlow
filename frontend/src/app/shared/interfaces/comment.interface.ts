import { IUser } from './user.interface';

export interface IComment {
  id: string;
  content: string;
  taskId: string;
  authorId: string;
  createdAt: string;
  updatedAt: string;
  author?: IUser;
}

export interface ICreateCommentRequest {
  content: string;
  mentionIds?: string[];
}

export interface IUpdateCommentRequest {
  content: string;
}
