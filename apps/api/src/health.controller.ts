import { Controller, Get } from '@nestjs/common';
import { APP_NAME } from '@maxi/shared';
import { Public } from './auth/decorators';

@Public()
@Controller('health')
export class HealthController {
  @Get()
  check() {
    // Explicit whitelist of fields: never return internals.
    return { status: 'ok', app: APP_NAME, time: new Date().toISOString() };
  }
}
