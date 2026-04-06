import { Response } from 'express';
import {
  IApiResponse,
  IApiError,
  IPaginatedResponse,
  IPagination,
} from '../interfaces/api-response.interface';

export const sendSuccess = <T>(
  res: Response,
  data: T,
  message = 'OK',
  statusCode = 200
): Response => {
  const body: IApiResponse<T> = { success: true, message, data };
  return res.status(statusCode).json(body);
};

export const sendCreated = <T>(res: Response, data: T, message = 'Created'): Response => {
  return sendSuccess(res, data, message, 201);
};

export const sendPaginated = <T>(
  res: Response,
  data: T[],
  pagination: IPagination,
  message = 'OK'
): Response => {
  const body: IPaginatedResponse<T> = { success: true, message, data, pagination };
  return res.status(200).json(body);
};

export const sendError = (
  res: Response,
  message: string,
  statusCode = 400,
  errors?: Record<string, string[]>
): Response => {
  const body: IApiError = { success: false, message, ...(errors && { errors }) };
  return res.status(statusCode).json(body);
};

export const buildPagination = (
  total: number,
  page: number,
  limit: number
): IPagination => ({
  total,
  page,
  limit,
  totalPages: Math.ceil(total / limit),
});
