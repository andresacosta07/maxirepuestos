// Restaura una copia de seguridad CON LA APP DETENIDA, para cuando la app no arranca (desde la app: Configuración › Copias de seguridad).
// Uso: powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Backup backups\<archivo>.db
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { backupDir, databasePath, pendingRestoreFile } from '../backups/backup-files';
import { OfflineRestoreError, restoreOffline } from '../backups/offline-restore';
import { appIsRunning, appPort, STOP_THE_APP } from './app-running';

async function main(): Promise<void> {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Uso: powershell -ExecutionPolicy Bypass -File scripts\\restore.ps1 -Backup backups\\<archivo>.db');
    process.exitCode = 1;
    return;
  }
  const port = appPort();
  if (await appIsRunning(port)) {
    console.error(STOP_THE_APP(port));
    process.exitCode = 1;
    return;
  }
  if (existsSync(pendingRestoreFile())) {
    console.error(`Hay una restauración pedida desde la app que aún no se aplicó (${pendingRestoreFile()}).`);
    console.error('Arranca con scripts\\start.bat para que se aplique, o borra ese archivo si ya no la quieres, y vuelve a intentar.');
    process.exitCode = 1;
    return;
  }

  try {
    const source = resolve(arg);
    if (!existsSync(source)) throw new OfflineRestoreError(`No existe el archivo de la copia: ${source}`);
    const result = restoreOffline({ source, database: databasePath(), backupFolder: backupDir() });
    console.log(`Restauración completa desde: ${basename(source)}`);
    if (result.safety && result.rawSafety) {
      console.log(`La base anterior no se pudo leer; sus archivos quedaron tal cual en: ${result.safety}`);
    } else if (result.safety) {
      console.log(`Lo que había antes quedó en la copia «${basename(result.safety)}» (se puede restaurar desde la app).`);
    }
    console.log('Ahora arranca la app con scripts\\start.bat (aplica las actualizaciones de la base) y vuelve a iniciar sesión.');
  } catch (error) {
    if (!(error instanceof OfflineRestoreError)) throw error;
    console.error(`No se restauró nada: ${error.message}`);
    process.exitCode = 1;
  }
}

void main();
