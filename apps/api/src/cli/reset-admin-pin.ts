// EMERGENCIA: da un PIN temporal nuevo a un administrador cuando nadie puede entrar.
// Uso (en el PC servidor, con la app DETENIDA): npm run admin:reset-pin -- <usuario>
// Sin usuario muestra los administradores activos.
import { PrismaClient } from '@prisma/client';
import { getConfig } from '../config';
import { activeAdmins, emergencyResetPin, EmergencyResetError } from '../auth/emergency-pin';
import { appIsRunning, STOP_THE_APP } from './app-running';

const USAGE = 'Uso: npm run admin:reset-pin -- <usuario>';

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
  const { port } = getConfig(); // también se detiene aquí si falta AUTH_SECRET
  // La app debe estar detenida: esto se hace en el servidor, no mientras la gente trabaja.
  if (await appIsRunning(port)) {
    console.error(STOP_THE_APP(port));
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
