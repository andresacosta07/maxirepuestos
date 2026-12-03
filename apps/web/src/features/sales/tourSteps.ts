import type { TourStep } from '../../components/Tour';

export const SALES_TOUR: readonly TourStep[] = [
  {
    title: 'Ventas',
    body: 'Aquí buscas los repuestos con su precio y cuántos quedan, y armas la venta: repuestos, repuestos de segunda y mano de obra. Esta guía de 1 minuto te muestra cómo usarla.',
  },
  {
    target: 'sales-search',
    title: 'Busca como quieras',
    body: 'Escribe la marca, la referencia o el vehículo, por ejemplo "monroe jetta". No importan las mayúsculas ni las tildes.',
  },
  {
    target: 'sales-filters',
    title: 'Filtra para encontrar más rápido',
    body: 'Filtra por estado del stock, categoría, marca, posición o lado, o marca «Solo con existencias» para ver únicamente lo que puedes vender. El botón "Limpiar" vuelve a mostrar todo.',
  },
  {
    target: 'sales-table',
    title: 'Cómo leer el stock',
    body: 'Rojo "Agotado": no queda nada. Amarillo "Stock bajo": quedan muy pocas unidades. Verde "Disponible": todo bien. «Pedido realizado» significa que ya viene mercancía en camino. Si ves un producto agotado o con stock bajo, avisa al administrador.',
  },
  {
    target: 'sales-table',
    title: 'Toca un producto para ver el detalle',
    body: 'Verás el precio, el stock, la posición, el lado, las ubicaciones y el proveedor del producto.',
  },
  {
    target: 'sales-cart',
    title: 'La venta actual',
    body: 'Con «Agregar» pones el repuesto en la venta. Aquí la abres y, sin cerrarla, puedes seguir agregando repuestos con su buscador (escribe y presiona Enter). También ajustas el precio (verás tu utilidad mientras lo cambias; no puede quedar por debajo del costo), sumar mano de obra (se reparte 50 % para el mecánico y 50 % para el taller), un repuesto de segunda o un repuesto comprado por fuera (pide lo que costó y de qué cuenta salió la plata), escribir los datos del cliente y registrar el pago.',
  },
  {
    target: 'sales-cart',
    title: 'Pagos y crédito',
    body: 'Elige con qué cuenta pagó el cliente (puedes combinar varias). Si paga menos del total, la venta queda abierta a crédito: ahí el nombre y el teléfono del cliente son obligatorios. Con mano de obra también piden la placa y el modelo del vehículo.',
  },
  {
    target: 'sales-cart',
    title: 'Ventas por Mercado Libre',
    body: 'En la venta actual, en «Dónde se vende», elige «Por Mercado Libre» y escribe la comisión que cobra. La plata llega a la cuenta menos esa comisión y ves la utilidad real de la venta.',
  },
  {
    target: 'sales-tabs',
    title: 'Ventas realizadas',
    body: 'En esta pestaña buscas una venta por el nombre o el teléfono del cliente, la placa, el modelo, el número de venta (VEN-000001) o la fecha. Ábrela para ver el detalle y, si quedó a crédito, registrar un abono hasta completar el pago. Si hay que corregir una venta, el administrador la anula (los repuestos vuelven al inventario).',
  },
  {
    target: 'sales-tabs',
    title: 'El comprobante',
    body: 'Al registrar la venta (o desde «Ventas realizadas» con el botón «Comprobante») ves cómo queda el comprobante. Si quieres, lo descargas en PDF o lo envías por WhatsApp con el número de venta. El PDF se genera solo en ese momento y no se guarda en el sistema; el cliente no ve el reparto con el mecánico.',
  },
  {
    target: 'theme',
    title: 'Cuida tus ojos',
    body: 'Cambia entre tema claro y oscuro cuando quieras. El sistema recuerda tu elección.',
  },
  {
    target: 'help',
    title: 'Esta guía siempre está disponible',
    body: 'Si se te olvida algo, toca el botón «?» de la esquina y vuelve a ver este recorrido.',
  },
];
