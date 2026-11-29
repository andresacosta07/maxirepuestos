import { describe, expect, it } from 'vitest';
import { activityHeaders } from './activity';

describe('aviso de actividad de la persona', () => {
  it('recién abierta la app avisa que hay actividad; pasados 5 minutos sin usarla, ya no', () => {
    expect(activityHeaders(Date.now())).toEqual({ 'x-user-active': '1' });
    expect(activityHeaders(Date.now() + 6 * 60_000)).toEqual({});
  });
});
