import type { Server } from 'socket.io';
import type { ServerToClientEvents, ClientToServerEvents, InterServerEvents, SocketData } from '../interfaces/socket.interface';

type IoServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

let _io: IoServer;

export const setIo = (io: IoServer): void => { _io = io; };
export const getIo = (): IoServer        => _io;
