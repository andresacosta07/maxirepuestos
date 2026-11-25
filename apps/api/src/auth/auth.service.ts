import { ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { LOCK_MINUTES, MAX_FAILED_LOGINS, type ChangePinInput, type LoginInput, type Role, type SessionUser, type SetupInput } from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { fakeVerifyPin, hashPin, hashToken, newSessionToken, verifyPin } from './pin-hasher';

/** A session lasts 12 hours from the last time it was used. */
export const SESSION_HOURS = 12;
export const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;
/** `lastSeenAt` is refreshed at most once a minute (so reading screens does not write to the database every time). */
const TOUCH_EVERY_MS = 60_000;

const BAD_CREDENTIALS = 'Usuario o PIN incorrecto';

export interface NewSession {
  user: SessionUser;
  token: string;
  maxAgeMs: number;
}

interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

const toSessionUser = (row: { id: string; name: string; username: string | null; role: string }): SessionUser => ({
  id: row.id,
  name: row.name,
  username: row.username ?? '',
  role: row.role as Role,
});

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** True while nobody has an account yet: the first person to open the app creates the administrator. */
  async needsSetup(): Promise<boolean> {
    return (await this.prisma.user.count({ where: { username: { not: null } } })) === 0;
  }

  async setup(input: SetupInput, client: ClientInfo): Promise<NewSession> {
    const passwordHash = await hashPin(input.pin);
    const created = await guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          // Checked inside the transaction so two simultaneous requests cannot both become the first administrator.
          if ((await tx.user.count({ where: { username: { not: null } } })) > 0) {
            throw new ForbiddenException('El sistema ya tiene usuarios. Inicia sesión.');
          }
          const user = await tx.user.create({ data: { name: input.name, username: input.username, passwordHash, role: 'ADMIN' } });
          await this.audit.log(
            { entity: 'User', entityId: user.id, action: 'SETUP', userId: user.id, ip: client.ip, changes: { username: user.username, role: 'ADMIN' } },
            tx,
          );
          return user;
        }),
      'Ese usuario ya existe',
    );
    return this.openSession(created, client);
  }

  /** Same answer for "no such user" and "wrong PIN"; five wrong PINs in a row lock that user for a few minutes. */
  async login(input: LoginInput, client: ClientInfo): Promise<NewSession> {
    const user = await this.prisma.user.findUnique({ where: { username: input.username } });
    if (!user || !user.isActive) {
      await fakeVerifyPin(input.pin); // same time as a real check
      throw new UnauthorizedException(BAD_CREDENTIALS);
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      const minutes = Math.max(1, Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000));
      throw tooManyAttempts(minutes);
    }

    if (!(await verifyPin(input.pin, user.passwordHash))) {
      const failed = user.failedLogins + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null },
      });
      await this.audit.log({ entity: 'User', entityId: user.id, action: lock ? 'LOGIN_LOCKED' : 'LOGIN_FAILED', userId: user.id, ip: client.ip });
      throw lock ? tooManyAttempts(LOCK_MINUTES) : new UnauthorizedException(BAD_CREDENTIALS);
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    const session = await this.openSession(user, client);
    await this.audit.log({ entity: 'User', entityId: user.id, action: 'LOGIN', userId: user.id, ip: client.ip });
    return session;
  }

  async logout(token: string | null, user: SessionUser, ip?: string): Promise<void> {
    if (token) await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    await this.audit.log({ entity: 'User', entityId: user.id, action: 'LOGOUT', userId: user.id, ip });
  }

  /** Returns the signed-in person for a cookie value, or null (no cookie, unknown, expired, or the user was deactivated). */
  async authenticate(token: string | null): Promise<SessionUser | null> {
    if (!token) return null;
    const session = await this.prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!session) return null;

    const now = new Date();
    if (session.expiresAt <= now || !session.user.isActive) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }
    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_MS) } });
    }
    return toSessionUser(session.user);
  }

  /** The person changes their own PIN: it asks for the current one, and every OTHER session of theirs is closed. */
  async changePin(user: SessionUser, currentToken: string | null, input: ChangePinInput, ip?: string): Promise<void> {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await verifyPin(input.currentPin, row.passwordHash))) throw new UnauthorizedException('El PIN actual no es correcto');
    const passwordHash = await hashPin(input.newPin);
    const keep = currentToken ? hashToken(currentToken) : '';
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, failedLogins: 0, lockedUntil: null } });
      await tx.session.deleteMany({ where: { userId: user.id, NOT: { tokenHash: keep } } });
      await this.audit.log({ entity: 'User', entityId: user.id, action: 'CHANGE_PIN', userId: user.id, ip }, tx);
    });
  }

  private async openSession(user: { id: string; name: string; username: string | null; role: string }, client: ClientInfo): Promise<NewSession> {
    const { token, tokenHash } = newSessionToken();
    const now = Date.now();
    await this.prisma.session.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }); // tidy up old ones
    await this.prisma.session.create({
      data: { tokenHash, userId: user.id, expiresAt: new Date(now + SESSION_MS), ip: client.ip ?? null, userAgent: client.userAgent?.slice(0, 200) ?? null },
    });
    return { user: toSessionUser(user), token, maxAgeMs: SESSION_MS };
  }
}

/** 429 with a message that says how long to wait. */
function tooManyAttempts(minutes: number): HttpException {
  return new HttpException(
    { message: `Demasiados intentos. Espera ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} e inténtalo de nuevo.`, statusCode: 429 },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
