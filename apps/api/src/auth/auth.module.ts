import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { ActorService } from './actor.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';

/** Sign-in with a PIN, sessions, roles and user management. The guard protects the whole API. */
@Global()
@Module({
  controllers: [AuthController, UsersController],
  providers: [AuthService, ActorService, UsersService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [ActorService],
})
export class AuthModule {}
