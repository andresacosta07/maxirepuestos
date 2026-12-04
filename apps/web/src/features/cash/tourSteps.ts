import type { TourStep } from '../../components/Tour';

export const CASH_TOUR: readonly TourStep[] = [
  {
    title: 'Cierre de caja',
    body: 'Aquí cuadras cada día el efectivo y todas las cuentas, como en tu Excel. La primera vez escribes los saldos iniciales; después cierras día por día, en orden.',
  },
  {
    target: 'cash-summary',
    title: 'De un vistazo',
    body: 'El total activo según el sistema, el descuadre acumulado (lo que ha faltado o sobrado al contar), los días que faltan por cerrar y el saldo de cada cuenta.',
  },
  {
    target: 'cash-day',
    title: 'Elige el día',
    body: 'Empieza en el primer día pendiente. Verás las ventas, lo cobrado por cuenta y lo que queda por cobrar (el crédito no afecta el cierre).',
  },
  {
    target: 'cash-profit',
    title: 'Ganancia del día',
    body: 'Lo que ganó el día, separado en repuestos del inventario, repuestos de segunda, comprados por fuera y mano de obra del taller. Toca cada tarjeta para ver venta por venta lo cobrado, lo que costó y la ganancia. Al lado, la utilidad del día (con comisiones, gastos, almuerzos y descuadre): es la misma cuenta del cierre de mes.',
  },
  {
    target: 'cash-day',
    title: 'Movimientos y cierre automático',
    body: 'Con los botones «+» registras gastos (siempre salen del efectivo), traslados entre cuentas, comisiones (como las de Mercado Libre) y retiros. Si la cuenta no tiene saldo suficiente, no deja sacar la plata. Al cerrar, el sistema descuenta solo el pago al mecánico, el almuerzo y las devoluciones de ventas anuladas.',
  },
  {
    target: 'cash-day',
    title: 'Cuenta lo que hay',
    body: 'En «Lo que hay» escribes lo que realmente cuentas en cada cuenta. El sistema muestra cuánto faltó o sobró. Al cerrar queda guardado como descuadre, se suma al acumulado y desde el día siguiente el saldo es lo que contaste.',
  },
  {
    target: 'cash-tabs',
    title: 'Cierres, descuadre y traslados',
    body: 'Aquí ves los días cerrados y el detalle del descuadre acumulado (solo el último día cerrado se puede reabrir, con un motivo). En «Traslados» está el registro de toda la plata que pasó de una cuenta a otra, por fechas.',
  },
  {
    target: 'cash-month',
    title: 'Cierre de mes',
    body: 'Al terminar el mes, aquí ves la utilidad (ganancia de los repuestos y mano de obra del taller, menos comisiones, gastos, arriendo y servicios). De ahí se deja la inversión, tú decides el pago al vendedor (y en junio y diciembre la bonificación al mecánico) y lo que queda es el pago para los dueños, desde las cuentas que elijas.',
  },
  {
    target: 'help',
    title: '¡Listo!',
    body: 'Puedes repetir esta guía cuando quieras con el botón «?» de la esquina.',
  },
];
