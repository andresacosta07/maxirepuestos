import { ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { lockMinutesFor, MAX_FAILED_LOGINS, type ChangePinInput, type LoginInput, type Role, type SessionUser, type SetupInput } from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { fakeVerifyPin, hashPin, hashToken, newSessionToken, verifyPin } from './pin-hasher';

/** Una sesión dura 12 horas desde la última vez que se usó. */
export const SESSION_HOURS = 12;
export const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;
/** `lastSeenAt` se actualiza como máximo una vez por minuto (así consultar pantallas no escribe en la base cada vez). */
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

  /** true mientras nadie tiene cuenta: la primera persona que abre la app crea al administrador. */
  async needsSetup(): Promise<boolean> {
    return (await this.prisma.user.count({ where: { username: { not: null } } })) === 0;
  }

  async setup(input: SetupInput, client: ClientInfo): Promise<NewSession> {
    const passwordHash = await hashPin(input.pin);
    const created = await guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          // Se revisa dentro de la transacción para que dos peticiones simultáneas no creen ambas al primer administrador.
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

  /**
   * Misma respuesta para «el usuario no existe» y «PIN equivocado»; cinco PIN equivocados seguidos bloquean al usuario (10, 30
   * y luego 60 minutos). Cada paso en los contadores es UNA sola sentencia atómica con su condición en el WHERE: los intentos
   * simultáneos no se saltan el conteo (cada PIN equivocado suma exactamente uno) y un PIN correcto que llega con la cuenta ya
   * bloqueada se rechaza.
   */
  async login(input: LoginInput, client: ClientInfo): Promise<NewSession> {
    const user = await this.prisma.user.findUnique({ where: { username: input.username } });
    if (!user || !user.isActive) {
      await fakeVerifyPin(input.pin); // same time as a real check
      throw new UnauthorizedException(BAD_CREDENTIALS);
    }
    if (isLocked(user.lockedUntil)) {
      // Mismo tiempo de respuesta que un PIN revisado (B-3): el aviso «espera N minutos» se mantiene porque le sirve a la persona
      // real (decisión documentada en AUDITORIA.md), pero la demora no delata nada más.
      await fakeVerifyPin(input.pin);
      throw tooManyAttempts(minutesLeft(user.lockedUntil));
    }

    if (!(await verifyPin(input.pin, user.passwordHash))) return this.wrongPin(user.id, client, FROM_LOGIN);

    // Entra solo si, a esta altura, nadie bloqueó la cuenta (otro intento pudo llegar al límite mientras tanto).
    const unlocked = await this.prisma.user.updateMany({ where: { id: user.id, ...NOT_LOCKED() }, data: { failedLogins: 0, lockedUntil: null, lockLevel: 0 } });
    if (unlocked.count === 0) throw tooManyAttempts(await this.lockMinutesLeft(user.id));
    const session = await this.openSession(user, client);
    await this.audit.log({ entity: 'User', entityId: user.id, action: 'LOGIN', userId: user.id, ip: client.ip });
    return session;
  }

  /**
   * Cuenta un PIN equivocado (de forma atómica) y bloquea la cuenta al llegar al límite. Siempre lanza un error.
   * Lo comparten el inicio de sesión y «Cambiar mi PIN» (B-4 de AUDITORIA.md): los mismos cinco intentos y el mismo bloqueo progresivo.
   */
  private async wrongPin(userId: string, client: ClientInfo, source: WrongPinSource): Promise<never> {
    const counted = await this.prisma.user.updateMany({ where: { id: userId, ...NOT_LOCKED() }, data: { failedLogins: { increment: 1 } } });
    if (counted.count === 0) throw tooManyAttempts(await this.lockMinutesLeft(userId)); // already locked meanwhile

    const { failedLogins, lockLevel } = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { failedLogins: true, lockLevel: true } });
    if (failedLogins < MAX_FAILED_LOGINS) {
      await this.audit.log({ entity: 'User', entityId: userId, action: source.failedAction, userId, ip: client.ip });
      throw new UnauthorizedException(source.wrongMessage);
    }

    const minutes = lockMinutesFor(lockLevel);
    // Solo UNO de varios intentos simultáneos hace el bloqueo: la condición sobre failedLogins se revisa en la misma sentencia.
    const locked = await this.prisma.user.updateMany({
      where: { id: userId, failedLogins: { gte: MAX_FAILED_LOGINS } },
      data: { failedLogins: 0, lockLevel: { increment: 1 }, lockedUntil: new Date(Date.now() + minutes * 60_000) },
    });
    if (locked.count === 1) {
      // Bloqueada con la sesión abierta (alguien prueba PIN en una sesión abierta): esa sesión tampoco puede seguir funcionando.
      if (source.closeSessionsOnLock) await this.prisma.session.deleteMany({ where: { userId } });
      await this.audit.log({
        entity: 'User',
        entityId: userId,
        action: 'LOGIN_LOCKED',
        userId,
        ip: client.ip,
        changes: { minutes, lockLevel: lockLevel + 1, via: source.via },
      });
    }
    throw tooManyAttempts(locked.count === 1 ? minutes : await this.lockMinutesLeft(userId));
  }

  private async lockMinutesLeft(userId: string): Promise<number> {
    const { lockedUntil } = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { lockedUntil: true } });
    return minutesLeft(lockedUntil);
  }

  async logout(token: string | null, user: SessionUser, ip?: string): Promise<void> {
    if (token) await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    await this.audit.log({ entity: 'User', entityId: user.id, action: 'LOGOUT', userId: user.id, ip });
  }

  /**
   * La persona con sesión para el valor de una cookie, o null (sin cookie, desconocida, vencida o usuario desactivado).
   * Con el uso, la sesión se renueva por otras SESSION_HOURS (como máximo una vez por minuto): `renewed` avisa para renovar
   * también la cookie del navegador, así la sesión solo se cierra tras 12 h SIN usar la app (antes vencía 12 h después de entrar).
   */
  async authenticate(token: string | null, userActive: boolean): Promise<{ user: SessionUser; renewed: boolean } | null> {
    if (!token) return null;
    const session = await this.prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!session) return null;

    const now = new Date();
    if (session.expiresAt <= now || !session.user.isActive) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }
    // Solo renueva cuando la PERSONA usó la app hace poco (la web lo avisa): las actualizaciones automáticas no la mantienen viva.
    const renewed = userActive && now.getTime() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS;
    if (renewed) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_MS) } });
    }
    return { user: toSessionUser(session.user), renewed };
  }

  /** La persona cambia su propio PIN: pide el actual y se cierran todas sus OTRAS sesiones. */
  async changePin(user: SessionUser, currentToken: string | null, input: ChangePinInput, ip?: string): Promise<void> {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (isLocked(row.lockedUntil)) throw tooManyAttempts(minutesLeft(row.lockedUntil));
    if (!(await verifyPin(input.currentPin, row.passwordHash))) return this.wrongPin(user.id, { ip }, FROM_CHANGE_PIN);
    const passwordHash = await hashPin(input.newPin);
    const keep = currentToken ? hashToken(currentToken) : '';
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, failedLogins: 0, lockedUntil: null, lockLevel: 0 } });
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

interface WrongPinSource {
  via: 'login' | 'change-pin';
  failedAction: 'LOGIN_FAILED' | 'CHANGE_PIN_FAILED';
  wrongMessage: string;
  closeSessionsOnLock: boolean;
}

const FROM_LOGIN: WrongPinSource = { via: 'login', failedAction: 'LOGIN_FAILED', wrongMessage: BAD_CREDENTIALS, closeSessionsOnLock: false };
const FROM_CHANGE_PIN: WrongPinSource = {
  via: 'change-pin',
  failedAction: 'CHANGE_PIN_FAILED',
  wrongMessage: 'El PIN actual no es correcto',
  closeSessionsOnLock: true,
};

/** La parte del WHERE que corresponde a una cuenta que no está bloqueada ahora. */
const NOT_LOCKED = () => ({ OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] });

const isLocked = (lockedUntil: Date | null): boolean => lockedUntil !== null && lockedUntil > new Date();

/** Minutos enteros que faltan por esperar (al menos 1). */
const minutesLeft = (lockedUntil: Date | null): number => Math.max(1, Math.ceil(((lockedUntil?.getTime() ?? 0) - Date.now()) / 60_000));

/** 429 con un mensaje que dice cuánto esperar. */
function tooManyAttempts(minutes: number): HttpException {
  return new HttpException(
    { message: `Demasiados intentos. Espera ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} e inténtalo de nuevo.`, statusCode: 429 },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
