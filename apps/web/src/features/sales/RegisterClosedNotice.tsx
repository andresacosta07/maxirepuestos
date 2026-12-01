import { useUser } from '../../lib/auth';

/**
 * Aviso de CAJA CERRADA (2026-12-01, decisión del usuario): con la caja de hoy cerrada no se registran ventas, abonos ni
 * anulaciones (la API lo rechaza). Al administrador le indica cómo reabrir el día; al vendedor, que le pida al administrador.
 */
export function RegisterClosedNotice() {
  const user = useUser();
  return (
    <p role="status" className="rounded-lg bg-warn-soft px-4 py-3 text-sm font-medium text-warn">
      La caja de hoy ya se cerró: no se pueden registrar ventas, abonos ni anulaciones.{' '}
      {user.role === 'ADMIN' ? (
        <>
          Para hacerlo, reabre el día en{' '}
          <a className="underline" href="#/caja">
            Cierre de caja
          </a>{' '}
          y ciérralo de nuevo después.
        </>
      ) : (
        'Pídele a un administrador que reabra el día.'
      )}
    </p>
  );
}
