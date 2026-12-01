import { describe, expect, it } from 'vitest';
import { REGISTER_ACTIONS, registerClosedMessage } from './register';

describe('caja de hoy cerrada', () => {
  it('cada acción dice qué no se puede hacer y cómo seguir', () => {
    expect(registerClosedMessage('SALE')).toContain('no se pueden registrar ventas');
    expect(registerClosedMessage('PAYMENT')).toContain('no se pueden recibir abonos');
    expect(registerClosedMessage('VOID')).toContain('no se pueden anular ventas');
    for (const action of REGISTER_ACTIONS) expect(registerClosedMessage(action)).toContain('reabrir el día en «Cierre de caja»');
  });
});
