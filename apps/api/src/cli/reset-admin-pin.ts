// EMERGENCY: gives an administrator a new temporary PIN when nobody can sign in.
// Usage (on the server PC, with the app STOPPED): npm run admin:reset-pin -- <usuario>
// Without a username it lists the active administrators.
import { createConnection } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { getConfig } from '../config';
import { activeAdmins, emergencyResetPin, EmergencyResetError } from '../auth/emergency-pin';

const USAGE = 'Uso: npm run admin:reset-pin -- <usuario>';

/**
 * The app must be stopped: this is done at the server, not while people are working.
 * It checks whether something LISTENS on the port (instant), not whether the app answers in time:
 * a busy app that answers slowly must still count as running. When in doubt, it says "running".
 */
function appIsRunning(port: number): Promise<boolean> {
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

async function run(prisma: PrismaClient, username: string | undefined): Promise<void> {
  if (!username) {
    const admins = await activeAdmins(prisma);
    console.log(USAGE);
    console.log(admins.length > 0 ? 'Administradores activos:' : 'No hay administradores activos.');
    for (const admin of admins) console.log(`  ${admin.username}  (${admin.name})`);
    return;
  }
  const result = await emergencyResetPin(prisma, username);
  console.log('');
  console.log(`PIN temporal de ${result.name} (${result.username}):  ${result.pin}`);
  console.log('');
  console.log('1. Arranca la app con scripts\\start.bat y entra con ese usuario y ese PIN.');
  console.log('2. Cámbialo enseguida en el menú: «Cambiar mi PIN».');
  console.log('3. Si los demás tampoco pueden entrar, restablece su PIN en Configuración › Usuarios.');
  console.log('El cambio quedó en la auditoría (sin el PIN).');
}

async function main(): Promise<void> {
  const { port } = getConfig(); // also stops here if AUTH_SECRET is missing
  if (await appIsRunning(port)) {
    console.error(`La app está encendida (algo responde en el puerto ${port}). Detenla (Ctrl+C en la ventana de start.bat) y vuelve a ejecutar este comando.`);
    process.exitCode = 1;
    return;
  }
  const prisma = new PrismaClient();
  try {
    await run(prisma, process.argv[2]);
  } catch (error) {
    if (!(error instanceof EmergencyResetError)) throw error;
    console.error(error.message);
    console.error(USAGE + '   (sin usuario muestra la lista de administradores)');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
