import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { USER_ACTIVE_HEADER, type Role } from '@maxi/shared';
import type { Request, Response } from 'express';
import { AuthService, SESSION_MS } from './auth.service';
import { SESSION_COOKIE, readCookie, sessionCookieOptions } from './cookies';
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
    const token = readCookie(request.headers.cookie, SESSION_COOKIE);
    const session = await this.auth.authenticate(token, request.headers[USER_ACTIVE_HEADER] === '1');
    if (!session || !token) throw new UnauthorizedException('Inicia sesión para continuar');
    const { user } = session;
    // El servidor renovó la sesión: el navegador también recibe otras 12 h (si no, borraba la cookie 12 h después de entrar).
    if (session.renewed) context.switchToHttp().getResponse<Response>().cookie(SESSION_COOKIE, token, sessionCookieOptions(request, SESSION_MS));
    setCurrentUser(user);

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets) ?? ['ADMIN'];
    if (!allowed.includes(user.role)) throw new ForbiddenException('No tienes permiso para hacer esto');
    return true;
  }
}
