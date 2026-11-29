import { Controller, Get } from '@nestjs/common';
import { APP_NAME } from '@maxi/shared';
import { Public } from './auth/decorators';

@Public()
@Controller('health')
export class HealthController {
  @Get()
  check() {
    // Explicit whitelist of fields: never return internals.
    // environment: «qa» en el ambiente de pruebas (la web muestra el aviso); cualquier otro valor es producción.
    return { status: 'ok', app: APP_NAME, environment: process.env.APP_ENV === 'qa' ? 'qa' : 'production', time: new Date().toISOString() };
  }
}
