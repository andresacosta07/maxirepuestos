import { Module } from '@nestjs/common';
import { BackupsController } from './backups.controller';
import { BackupsService } from './backups.service';
import { IntegrityService } from './integrity.service';

@Module({
  controllers: [BackupsController],
  providers: [BackupsService, IntegrityService],
})
export class BackupsModule {}
