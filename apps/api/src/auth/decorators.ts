import { SetMetadata } from '@nestjs/common';
import type { Role } from '@maxi/shared';

export const PUBLIC_KEY = 'auth:public';
export const ROLES_KEY = 'auth:roles';

/** The route needs no session (health check, sign-in, first-run setup). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/**
 * The roles that may call the route. DENY BY DEFAULT: without this decorator only ADMIN gets in,
 * so a new endpoint is never open to a salesperson by accident.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
