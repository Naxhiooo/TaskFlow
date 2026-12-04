import { authenticateSocket, handleProjectRooms, IoSocket } from '../config/socket.handlers';
import { projectRepository } from '../repositories/project.repository';
import { verifyAccessToken } from '../utils/jwt.utils';

jest.mock('../repositories/project.repository');
jest.mock('../utils/jwt.utils');
jest.mock('../utils/logger.utils', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() } }));

const PROJECT = '11111111-1111-4111-8111-111111111111';
const ROOM = `project:${PROJECT}`;

/** A connection with the room handlers: `send` plays an event from the client and waits for its handler. */
const connect = () => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const socket = {
    data: { user: { userId: 'user-1', name: 'user@test.dev' } },
    disconnected: false,
    on: jest.fn((event: string, handler: (...args: unknown[]) => unknown) => { handlers.set(event, handler); }),
    join: jest.fn(),
    leave: jest.fn(),
  };
  handleProjectRooms(socket as unknown as IoSocket);
  const send = async (event: string, ...args: unknown[]) => { await handlers.get(event)!(...args); };
  return { socket, send };
};

const membership = (member: unknown) => (projectRepository.findMember as jest.Mock).mockResolvedValue(member);

describe('project rooms', () => {
  it('lets a member of the project join its room', async () => {
    membership({ userId: 'user-1', role: 'MEMBER' });
    const { socket, send } = connect();

    await send('project:join', PROJECT);

    expect(projectRepository.findMember).toHaveBeenCalledWith(PROJECT, 'user-1');
    expect(socket.join).toHaveBeenCalledWith(ROOM);
  });

  it('ignores someone who is not a member of the project', async () => {
    membership(null);
    const { socket, send } = connect();

    await send('project:join', PROJECT);

    expect(socket.join).not.toHaveBeenCalled();
  });

  it('ignores anything that is not a project ID, without asking the database', async () => {
    const { socket, send } = connect();

    for (const value of ['not-an-id', 42, { id: PROJECT }, [PROJECT], undefined]) await send('project:join', value);

    expect(projectRepository.findMember).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('does not join a room the client left before the membership check answered', async () => {
    let answer!: (member: unknown) => void;
    (projectRepository.findMember as jest.Mock).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { socket, send } = connect();

    const joining = send('project:join', PROJECT);
    await send('project:leave', PROJECT);
    answer({ userId: 'user-1', role: 'MEMBER' });
    await joining;

    expect(socket.leave).toHaveBeenCalledWith(ROOM);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('does not join once the connection has closed', async () => {
    membership({ userId: 'user-1', role: 'MEMBER' });
    const { socket, send } = connect();
    socket.disconnected = true;

    await send('project:join', PROJECT);

    expect(socket.join).not.toHaveBeenCalled();
  });

  it('joins nothing, and does not throw, when the check fails', async () => {
    (projectRepository.findMember as jest.Mock).mockRejectedValue(new Error('database down'));
    const { socket, send } = connect();

    await expect(send('project:join', PROJECT)).resolves.toBeUndefined();
    expect(socket.join).not.toHaveBeenCalled();
  });
});

describe('authenticateSocket', () => {
  const handshake = (auth: Record<string, unknown>) => {
    const socket = { handshake: { auth }, data: {} } as unknown as IoSocket;
    const next = jest.fn();
    authenticateSocket(socket, next);
    return { socket, next };
  };

  it('refuses a connection without a token', () => {
    const { next } = handshake({});

    expect(next).toHaveBeenCalledWith(new Error('Unauthorized'));
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('refuses a token that does not verify', () => {
    (verifyAccessToken as jest.Mock).mockImplementation(() => { throw new Error('jwt expired'); });

    const { next } = handshake({ token: 'expired' });

    expect(next).toHaveBeenCalledWith(new Error('Unauthorized'));
  });

  it('keeps who connected, until when, and in which session', () => {
    (verifyAccessToken as jest.Mock).mockReturnValue({ sub: 'user-1', email: 'user@test.dev', exp: 1_900_000_000, sid: 'session-1' });

    const { socket, next } = handshake({ token: 'valid' });

    expect(next).toHaveBeenCalledWith();
    expect(socket.data).toEqual({
      user: { userId: 'user-1', name: 'user@test.dev' }, tokenExp: 1_900_000_000, sessionId: 'session-1',
    });
  });
});
