import { createConnection } from 'node:net';

/** PORT del .env (3000 por defecto). */
export function appPort(): number {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválido en .env');
  return port;
}

/**
 * Si la app está encendida, para las herramientas que solo pueden correr con ella DETENIDA.
 * Comprueba si algo ESCUCHA en el puerto (instantáneo), no si la app responde a tiempo: una app ocupada que responde
 * lento también cuenta como encendida. En caso de duda, dice «encendida».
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
