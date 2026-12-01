import http from 'http';
import { AddressInfo } from 'net';
import express, { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { AppError, errorMiddleware, notFoundMiddleware } from '../middlewares/error.middleware';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../utils/logger.utils', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

const clientVersion = '5.22.0';
const prismaError = (code: string) => new Prisma.PrismaClientKnownRequestError(`fallo ${code} en "tasks"`, { code, clientVersion });

// ── Test server: each route fails with one kind of error ───────────────
let server: http.Server;
let base = '';

beforeAll((done) => {
  const app = express();
  app.use(express.json({ limit: '1kb' }));
  const fail = (err: unknown) => (_req: Request, _res: Response, next: NextFunction) => next(err);
  app.get('/app-error', fail(new AppError('No tienes acceso a este proyecto', 403)));
  app.get('/email-failed', fail(new AppError('No se pudo enviar el correo.', 502)));
  app.get('/p2025', fail(prismaError('P2025')));
  app.get('/p2002', fail(prismaError('P2002')));
  app.get('/p2003', fail(prismaError('P2003')));
  app.get('/p9999', fail(prismaError('P9999')));
  app.get('/validation', fail(new Prisma.PrismaClientValidationError('Invalid value for argument `status`', { clientVersion })));
  app.get('/boom', fail(new Error('se rompió algo con datos internos')));
  app.post('/json', (_req: Request, res: Response) => { res.json({ ok: true }); });
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  server = app.listen(0, '127.0.0.1', () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});

afterAll((done) => { server.close(done); });

const call = async (path: string, init?: RequestInit) => {
  const res = await fetch(base + path, init);
  return {
    status: res.status,
    type:   res.headers.get('content-type') ?? '',
    body:   (await res.json()) as { success: boolean; message: string },
  };
};

// ── Tests ──────────────────────────────────────────────────────────────
describe('errorMiddleware', () => {
  it.each([
    ['/app-error',    403, 'No tienes acceso a este proyecto'],
    ['/email-failed', 502, 'No se pudo enviar el correo.'],
    ['/p2025',        404, 'El recurso no existe o ya fue eliminado.'],
    ['/p2002',        409, 'Ya existe un registro con esos datos.'],
    ['/p2003',        400, 'La petición hace referencia a un registro que no existe.'],
    ['/validation',   400, 'La petición tiene datos no válidos.'],
  ])('%s answers %i with its message', async (path, status, message) => {
    expect(await call(path)).toMatchObject({ status, body: { success: false, message } });
  });

  it.each([['/p9999'], ['/boom']])('%s answers 500 without the details of the error', async (path) => {
    const res = await call(path);

    expect(res).toMatchObject({ status: 500, body: { success: false, message: 'Internal server error' } });
    expect(JSON.stringify(res.body)).not.toMatch(/datos internos|P9999|tasks/);
  });

  it('answers 400 to a body that is not JSON, and 413 to one over the limit', async () => {
    const post = (body: string) => call('/json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

    expect(await post('{"title": ')).toMatchObject({ status: 400, body: { message: 'El cuerpo de la petición no es JSON válido.' } });
    expect(await post(JSON.stringify({ text: 'x'.repeat(2000) })))
      .toMatchObject({ status: 413, body: { message: 'La petición es demasiado grande.' } });
  });
});

describe('notFoundMiddleware', () => {
  it('answers a route that does not exist with a JSON 404', async () => {
    const res = await call('/api/v1/no-existe');

    expect(res).toMatchObject({ status: 404, body: { success: false, message: 'Ruta no encontrada.' } });
    expect(res.type).toMatch(/application\/json/);
  });
});
