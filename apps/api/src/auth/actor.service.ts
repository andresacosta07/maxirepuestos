import { Injectable, UnauthorizedException } from '@nestjs/common';
import { currentUser } from './request-context';

/** Who is making the current request: every change, movement and audit record is signed with this id. */
@Injectable()
export class ActorService {
  /** Resolve this BEFORE opening a SQLite transaction. */
  async getId(): Promise<string> {
    const user = currentUser();
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar');
    return user.id;
  }
}
