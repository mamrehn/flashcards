/** The relay as a whole: HTTP health check, WebSocket server and its rooms. */
import http from 'node:http';
import { type RawData, type WebSocket, WebSocketServer } from 'ws';
import { Connection } from './connection.ts';
import { handleDisconnect } from './disconnect.ts';
import { createRouter } from './handlers/router.ts';
import { MAX_MESSAGE_BYTES } from './limits.ts';
import { errorText } from './log.ts';
import { isAllowedOrigin } from './origins.ts';
import { RoomRegistry } from './room-registry.ts';

const PING_INTERVAL_MS = 30_000;

export interface Relay {
    /** @returns the port it is bound to (a free one for port 0) */
    readonly listen: (port: number) => Promise<number>;
    readonly close: () => Promise<void>;
}

function createHealthServer(): http.Server {
    return http.createServer((request, response) => {
        if (request.url === '/health') {
            response.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
            return;
        }
        response.writeHead(404).end();
    });
}

/** Text frames arrive as one Buffer (the default `binaryType` of ws). */
function frameText(raw: RawData): string {
    return Buffer.isBuffer(raw) ? raw.toString('utf8') : '';
}

export function createRelay(): Relay {
    const rooms = new RoomRegistry();
    const route = createRouter(rooms);
    const connections = new Set<Connection>();
    const httpServer = createHealthServer();
    const sockets = new WebSocketServer({
        noServer: true,
        maxPayload: MAX_MESSAGE_BYTES,
        perMessageDeflate: { clientNoContextTakeover: true },
    });

    function receive(connection: Connection, raw: RawData): void {
        const { action, warn } = connection.rateLimiter.take();
        if (warn) {
            connection.sendError('RATE_LIMITED', 'Zu viele Nachrichten. Bitte warte einen Moment.');
        }
        if (action === 'terminate') connection.terminate();
        else if (action === 'accept') route(connection, frameText(raw));
    }

    function welcome(socket: WebSocket): void {
        const connection = new Connection(socket);
        connections.add(connection);
        socket.on('pong', () => {
            connection.markAlive();
        });
        socket.on('message', (raw) => {
            receive(connection, raw);
        });
        socket.on('close', () => {
            connections.delete(connection);
            try {
                handleDisconnect(rooms, connection);
            } catch (error) {
                console.error('Disconnect handling failed:', error);
            }
        });
        socket.on('error', (error) => {
            console.error('WebSocket error:', error.message);
        });
    }

    httpServer.on('upgrade', (request, socket, head) => {
        const origin = request.headers.origin ?? '';
        if (!isAllowedOrigin(origin)) {
            console.warn(`Rejected WebSocket from origin: ${origin.slice(0, 100)}`);
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            socket.destroy();
            return;
        }
        sockets.handleUpgrade(request, socket, head, welcome);
    });

    const pingTimer = setInterval(() => {
        for (const connection of connections) {
            // Each socket is isolated: `ping()` on a socket that just entered
            // CLOSING throws, and an exception escaping a setInterval callback
            // would crash the process and drop every room on this machine.
            try {
                connection.checkAlive();
            } catch (error) {
                console.warn('heartbeat ping failed:', errorText(error));
            }
        }
    }, PING_INTERVAL_MS);

    return {
        listen: (port) =>
            new Promise((resolve) => {
                httpServer.listen(port, () => {
                    const address = httpServer.address();
                    resolve(typeof address === 'object' && address ? address.port : port);
                });
            }),
        close: () =>
            new Promise((resolve) => {
                clearInterval(pingTimer);
                for (const connection of connections) connection.closeForRestart();
                rooms.clear();
                sockets.close(() => {
                    httpServer.close(() => {
                        resolve();
                    });
                });
            }),
    };
}
