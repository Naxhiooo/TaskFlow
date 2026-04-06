import { IUserPublic } from './user.interface';

export interface IComment {
  id: string;
  content: string;
  taskId: string;
  authorId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICommentWithAuthor extends IComment {
  author: IUserPublic;
}

export interface ICreateCommentDto {
  content: string;
}

export interface IUpdateCommentDto {
  content: string;
}
