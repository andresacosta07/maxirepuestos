import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { changePinSchema, loginSchema, setupSchema, type ChangePinInput, type LoginInput, type SetupInput } from '@maxi/shared';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService, type NewSession } from './auth.service';
import { SESSION_COOKIE, readCookie, sessionCookieOptions } from './cookies';
import { Public, Roles } from './decorators';
import { currentUser } from './request-context';

/** Attempts per minute per address on the sensitive routes (AUTH_THROTTLE_LIMIT in .env overrides it; the tests use it). */
const attemptsPerMinute = (fallback: number): number => Number(process.env.AUTH_THROTTLE_LIMIT ?? fallback);

const clientOf = (req: Request) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

/** Sign-in, sign-out and "who am I". Both roles may use the routes that need a session. */
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** The web asks this before anything else: show the sign-in screen, or the first-run setup. */
  @Public()
  @Get('status')
  async status() {
    return { needsSetup: await this.auth.needsSetup() };
  }

  /** Creates the first administrator. It only works while there are no users. */
  @Public()
  @Throttle({ default: { limit: attemptsPerMinute(5), ttl: 60_000 } })
  @HttpCode(200)
  @Post('setup')
  async setup(@Body(new ZodValidationPipe(setupSchema)) body: SetupInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.startSession(await this.auth.setup(body, clientOf(req)), req, res);
  }

  /** At most 10 attempts a minute from one address, on top of the lock after 5 wrong PINs for one user. */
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
