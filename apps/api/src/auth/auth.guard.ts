import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@maxi/shared';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { SESSION_COOKIE, readCookie } from './cookies';
import { PUBLIC_KEY, ROLES_KEY } from './decorators';
import { setCurrentUser } from './request-context';

/**
 * Runs before EVERY route: needs a valid session, and the person's role must be allowed.
 * Routes are closed by default (see `Roles`); `@Public()` opens one to everybody.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const user = await this.auth.authenticate(readCookie(request.headers.cookie, SESSION_COOKIE));
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar');
    setCurrentUser(user);

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets) ?? ['ADMIN'];
    if (!allowed.includes(user.role)) throw new ForbiddenException('No tienes permiso para hacer esto');
    return true;
  }
}
