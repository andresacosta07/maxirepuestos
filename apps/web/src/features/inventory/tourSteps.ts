import type { TourStep } from '../../components/Tour';

export const INVENTORY_TOUR: readonly TourStep[] = [
  {
    title: '¡Bienvenido a Maxi Repuestos!',
    body: 'Aquí ves todo tu inventario: qué repuestos tienes, cuántos quedan y a qué precio se venden. Esta guía de 1 minuto te muestra cómo usarlo. Puedes avanzar con los botones o con las flechas del teclado.',
  },
  {
    target: 'summary',
    title: 'Un vistazo rápido',
    body: 'Estas tarjetas cuentan cuántos productos tienes, cuántos están agotados, con stock bajo o con un pedido en camino. Toca una para ver solo esos productos.',
  },
  {
    target: 'search',
    title: 'Busca como quieras',
    body: 'Escribe la marca, la referencia o el vehículo, por ejemplo "monroe jetta". No importan las mayúsculas ni las tildes. Atajo: presiona la tecla "/" para llegar aquí rápido.',
  },
  {
    target: 'filters',
    title: 'Filtra para encontrar más rápido',
    body: 'Filtra por estado del stock, categoría, marca o proveedor. El botón "Limpiar" vuelve a mostrar todo.',
  },
  {
    target: 'table',
    title: 'Cómo leer el stock',
    body: 'Rojo "Agotado": no queda nada. Amarillo "Stock bajo": hay menos del mínimo. Azul "Faltan N": hay, pero aún no llegas a tu stock objetivo. Verde "Disponible": todo bien. Si ya hiciste un pedido verás además "Pedido realizado", para que no lo pidas dos veces.',
  },
  {
    target: 'table',
    title: 'Toca un producto para ver y editar todo',
    body: 'Se abre una ventana con pestañas: Resumen (datos, stock y el precio explicado; toca la «i» junto a cada término para entenderlo), Editar (cambia cualquier dato, el proveedor y el precio bruto; con el interruptor «Usar configuración global» decides si la utilidad es la de su categoría o una propia), Stock y movimientos, e Historial de precios. Abajo puedes desactivar el producto.',
  },
  {
    target: 'nav-orders',
    title: 'Pedidos a proveedores',
    body: 'Cuando algo se agote, entra aquí: el sistema te arma los pedidos por proveedor y genera un Excel para cada uno. El número rojo indica cuántos productos están por pedir.',
  },
  {
    target: 'new-product',
    title: 'Crea un producto',
    body: 'Para agregar un repuesto suelto llena este formulario. Categoría, marca, proveedor, posición, lado y ubicación se eligen de listas desplegables (con buscador). Si falta alguna, agrégala antes en Configuración. El proveedor puedes dejarlo vacío y asignarlo después.',
  },
  {
    target: 'more-actions',
    title: 'Excel y stock mínimo',
    body: 'Lo que se usa de vez en cuando vive en este botón (⋯). «Importar desde Excel» carga muchos productos con la plantilla y te muestra qué pasaría antes de guardar. «Exportar a Excel» descarga lo que estás viendo, respetando tu búsqueda y filtros. «Cambiar stock mínimo» pone el mismo mínimo a todos los productos que estás viendo (primero filtra, por ejemplo por categoría) y te dice a cuántos afecta antes de guardar.',
  },
  {
    target: 'theme',
    title: 'Cuida tus ojos',
    body: 'Cambia entre tema claro y oscuro desde el menú lateral, cuando quieras. El sistema recuerda tu elección.',
  },
  {
    target: 'help',
    title: 'Esta guía siempre está disponible',
    body: 'Si algún día se te olvida algo, toca el botón «?» de la esquina inferior derecha y vuelve a ver este recorrido. ¡Listo para empezar!',
  },
];

export const SETTINGS_TOUR: readonly TourStep[] = [
  {
    title: 'Configuración',
    body: 'Aquí defines con qué valores se calcula el precio de venta y administras las listas del sistema: categorías, proveedores, marcas y ubicaciones. Siempre te mostramos qué productos cambiarían antes de guardar.',
  },
  {
    target: 'settings-tabs',
    title: 'El menú de configuración',
    body: 'Está agrupado: «Precios» (IVA, utilidad y redondeo generales); «Inventario» (categorías con su utilidad, proveedores con su descuento, marcas, posiciones, lados y ubicaciones); «Ventas y caja» (mecánicos y cuentas) y «Sistema» (usuarios y copias de seguridad).',
  },
  {
    target: 'settings-formula',
    title: 'Una sola regla de precio',
    body: 'Precio bruto, menos el descuento del proveedor, más el IVA, más la utilidad, redondeado. El ejemplo se actualiza con tus valores para que veas cómo queda un precio.',
  },
  {
    target: 'settings-general',
    title: 'Valores generales',
    body: 'El IVA (el mismo para todos los productos), la utilidad general y el redondeo. Al editarlos verás cuántos productos se recalculan antes de confirmar.',
  },
  {
    target: 'help',
    title: '¡Listo!',
    body: 'La utilidad de un producto puede ser propia: se cambia en la ventana del producto, pestaña Editar, con el interruptor «Usar configuración global». Puedes repetir esta guía con el botón «?» de la esquina.',
  },
];
export const HISTORY_TOUR: readonly TourStep[] = [
  {
    title: 'Historial',
    body: 'Aquí queda registrado todo: cada entrada y salida de stock y cada cambio de precio, con fecha, usuario y motivo. Nada se borra.',
  },
  {
    target: 'history-tabs',
    title: 'Dos historiales',
    body: '«Movimientos de stock» muestra entradas, salidas y ajustes. «Cambios de precio» muestra cuánto cambió cada precio y por qué (edición, cambio de configuración, importación…).',
  },
  {
    target: 'history-filters',
    title: 'Encuentra lo que buscas',
    body: 'Busca por producto, filtra por tipo y elige un rango de fechas. Toca un producto de la lista para abrir su ficha.',
  },
  {
    target: 'help',
    title: '¡Listo!',
    body: 'Puedes repetir esta guía cuando quieras con el botón «?» de la esquina.',
  },
];

export const ORDERS_TOUR: readonly TourStep[] = [
  {
    title: 'Pedidos a proveedores',
    body: 'Esta pantalla te ayuda a reponer lo que se agotó: arma un pedido por proveedor, envíale la solicitud por WhatsApp o correo y, cuando llegue la mercancía, el sistema lo detecta. Te lo explico paso a paso.',
  },
  {
    target: 'orders-tabs',
    title: 'Dos pestañas',
    body: '«Por pedir» muestra lo que está agotado o con stock bajo. «Pedidos realizados» muestra lo que ya pediste y está por llegar.',
  },
  {
    target: 'orders-group',
    title: 'Todo agrupado por proveedor',
    body: 'Cada tarjeta es un proveedor con dos partes: «Por ventas recientes» (lo que se acabó por ventas o salidas de los últimos 60 días, ya marcado) y «Agotados de antes» (mercancía quieta, recogida y sin marcar: ábrela y marca lo que sí quieras pedir). Ajusta la cantidad (sugerimos lo que falta para el stock objetivo) y, si un proveedor no tiene un repuesto, cámbialo en «Pedir a».',
  },
  {
    target: 'orders-create',
    title: 'Revisa y crea el pedido',
    body: 'Primero ves cómo queda el pedido y puedes arrepentirte: no se guarda nada hasta que confirmes. Ahí puedes cambiar cantidades, quitar productos o agregar otros del mismo proveedor y, si es de contado, escribir el valor real de la factura y pagarla de una vez. Al confirmar, el pedido pasa a «Pedidos realizados» y puedes enviarlo por WhatsApp, correo o impreso.',
  },
  {
    target: 'orders-new',
    title: 'Pedir cualquier producto',
    body: '¿Necesitas algo que no está en la lista (por ejemplo, para completar el mínimo de un pedido)? Toca «+ Nuevo pedido», elige el proveedor y busca sus productos. Lo que ya está pedido sale de esta lista.',
  },
  {
    target: 'orders-tabs',
    title: 'Cuando llegue la mercancía',
    body: 'En «Pedidos realizados» abre el pedido y toca «Recibir mercancía» (puedes recibir una parte). También funciona registrando una «Entrada» en el producto: el sistema detecta el pedido solo y actualiza el stock.',
  },
  {
    target: 'help',
    title: '¡Listo!',
    body: 'Puedes repetir esta guía cuando quieras con el botón «?» de la esquina.',
  },
];
