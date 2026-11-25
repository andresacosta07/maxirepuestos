import type { TourStep } from '../../components/Tour';

export const PAYABLES_TOUR: readonly TourStep[] = [
  {
    title: 'Cuentas por pagar',
    body: 'Aquí van las facturas de pedidos, el arriendo, los servicios y cualquier pago pendiente. La idea es pagarlas cuando haya capacidad, y el sistema te muestra a cuáles alcanza la plata.',
  },
  {
    target: 'payables-summary',
    title: 'Lo que tienes y lo que debes',
    body: 'Disponible hoy (efectivo + cuentas), lo que debes, lo vencido y lo que vence esta semana. También ves el costo de lo vendido este mes: la plata que queda para pagar las facturas de proveedores.',
  },
  {
    target: 'payables-tabs',
    title: 'Por pagar, pagadas y facturas fijas',
    body: 'En «Por pagar» cada factura dice si alcanza (pagando primero lo que vence antes). Con «Pagar» eliges de qué cuenta sale la plata, que siempre se elige. En «Facturas fijas» dejas el arriendo y los servicios para generarlos cada mes con un clic.',
  },
  {
    target: 'help',
    title: '¡Listo!',
    body: 'Puedes repetir esta guía cuando quieras con el botón «?» de la esquina.',
  },
];
