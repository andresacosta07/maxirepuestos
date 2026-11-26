import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { authAttemptsPerMinute } from '../config';
import { Throttle } from '@nestjs/throttler';
import { changePinSchema, loginSchema, setupSchema, type ChangePinInput, type LoginInput, type SetupInput } from '@maxi/shared';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService, type NewSession } from './auth.service';
import { SESSION_COOKIE, readCookie, sessionCookieOptions } from './cookies';
import { Public, Roles } from './decorators';
import { currentUser } from './request-context';

/** Intentos por minuto por dirección en las rutas sensibles (AUTH_THROTTLE_LIMIT del .env, validado, lo cambia; las pruebas lo usan). */
const attemptsPerMinute = (fallback: number): number => authAttemptsPerMinute(fallback);

const clientOf = (req: Request) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

/** Iniciar y cerrar sesión, y «quién soy». Los dos roles pueden usar las rutas que necesitan sesión. */
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** La web pregunta esto antes que nada: mostrar la pantalla de acceso o la de primer arranque. */
  @Public()
  @Get('status')
  async status() {
    return { needsSetup: await this.auth.needsSetup() };
  }

  /** Crea el primer administrador. Solo funciona mientras no hay usuarios. */
  @Public()
  @Throttle({ default: { limit: attemptsPerMinute(5), ttl: 60_000 } })
  @HttpCode(200)
  @Post('setup')
  async setup(@Body(new ZodValidationPipe(setupSchema)) body: SetupInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.startSession(await this.auth.setup(body, clientOf(req)), req, res);
  }

  /** Máximo 10 intentos por minuto desde una dirección, además del bloqueo tras 5 PIN equivocados de un usuario. */
  @Public()
  @Throttle({ default: { limit: attemptsPerMinute(10), ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  async login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.startSession(await this.auth.login(body, clientOf(req)), req, res);
  }

  @Roles('ADMIN', 'VENDEDOR')
  @HttpCode(200)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = currentUser();
    if (user) await this.auth.logout(readCookie(req.headers.cookie, SESSION_COOKIE), user, req.ip);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }

  @Roles('ADMIN', 'VENDEDOR')
  @Get('me')
  me() {
    return { user: currentUser() };
  }

  @Roles('ADMIN', 'VENDEDOR')
  @Throttle({ default: { limit: attemptsPerMinute(10), ttl: 60_000 } })
  @HttpCode(200)
  @Post('change-pin')
  async changePin(@Body(new ZodValidationPipe(changePinSchema)) body: ChangePinInput, @Req() req: Request) {
    const user = currentUser();
    if (user) await this.auth.changePin(user, readCookie(req.headers.cookie, SESSION_COOKIE), body, req.ip);
    return { ok: true };
  }

  private startSession(session: NewSession, req: Request, res: Response) {
    res.cookie(SESSION_COOKIE, session.token, sessionCookieOptions(req, session.maxAgeMs));
    return { user: session.user };
  }
}
