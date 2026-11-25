import { createConnection } from 'node:net';

/** PORT from .env (3000 by default). */
export function appPort(): number {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválido en .env');
  return port;
}

/**
 * Whether the app is running, for the tools that must only run with it STOPPED.
 * It checks whether something LISTENS on the port (instant), not whether the app answers in time:
 * a busy app that answers slowly must still count as running. When in doubt, it says "running".
 */
export function appIsRunning(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(3000);
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', (error: NodeJS.ErrnoException) => done(error.code !== 'ECONNREFUSED'));
  });
}

export const STOP_THE_APP = (port: number): string =>
  `La app está encendida (algo responde en el puerto ${port}). Detenla (Ctrl+C en la ventana de start.bat) y vuelve a ejecutar este comando.`;
