import type { TourStep } from '../../components/Tour';

export const DASHBOARD_TOUR: readonly TourStep[] = [
  {
    title: 'Tablero',
    body: 'Los números más importantes del negocio en una sola pantalla: cuánto vale la mercancía, cómo van las ventas, qué se vende más y qué conviene pedir. Solo lo ve el administrador.',
  },
  {
    target: 'dash-filters',
    title: 'Elige el período y la categoría',
    body: 'Todo lo de abajo se calcula con estos filtros: un atajo (este mes, últimos 30 días…) o tus propias fechas, y si quieres una sola categoría.',
  },
  {
    target: 'dash-stock',
    title: 'Cuánto vale tu mercancía',
    body: 'Al final de la fecha «hasta»: a precio bruto, a costo con IVA (lo que tienes invertido) y a precio de venta (lo que entraría si vendes todo). Los ⓘ explican cada valor.',
  },
  {
    target: 'dash-sales',
    title: 'Cómo van las ventas',
    body: 'Ventas, utilidad, margen y ticket promedio, comparados con el período anterior de la misma duración. En el gráfico pasa el mouse (o usa las flechas) para ver cada día.',
  },
  {
    target: 'dash-categories',
    title: 'Qué se vende más',
    body: 'Cada categoría con su repuesto estrella, y los 10 repuestos más vendidos con el stock que tienen hoy.',
  },
  {
    target: 'dash-restock',
    title: 'Qué pedir según lo que vendes',
    body: 'Con el ritmo de venta del período, cuántos días te dura el stock y cuánto conviene pedir para los días que elijas (descontando lo que ya viene en camino). Primero lo más urgente.',
  },
  {
    target: 'dash-idle',
    title: 'Mercancía quieta',
    body: 'Lo que tiene unidades pero no se vendió en el período: plata quieta. Sirve para no volver a pedirlo o para moverlo con una promoción.',
  },
  {
    target: 'help',
    title: '¡Listo!',
    body: 'Puedes repetir esta guía cuando quieras con el botón «?» de la esquina.',
  },
];
