# Importar productos desde Excel

La importación es **estricta**: las filas con errores no se importan y se te entrega un Excel con el motivo de cada una. Las filas válidas sí se importan. Se puede subir **de dos formas**:

1. **Tu Excel actual tal como está** (un libro con una hoja por categoría). Es lo más fácil para la carga inicial: ver «Tu Excel actual» más abajo.
2. **La plantilla estándar** (una sola hoja *Productos*): sirve para cargas y actualizaciones posteriores.

## Pasos
1. En *Inventario › Importar Excel*, elige el archivo (o descarga la plantilla: `http://localhost:3000/api/imports/template.xlsx`).
2. **Vista previa** (no guarda nada): cuántos productos se crean, cuántos se actualizan, cuántas filas tienen errores y qué marcas/ubicaciones nuevas se crearían.
3. **Errores**: descarga el Excel con las filas que fallan y el motivo. Corrígelas (o corrige tu Excel original) y vuelve a subir: lo que ya se importó no se duplica.
4. **Confirmar** (marca «actualizar stock» solo si quieres que la cantidad del Excel reemplace el stock de productos que ya existen).

Máximo 5 MB y 5.000 filas. Un archivo `.xlsm` se lee solo como datos (las macros no se ejecutan).

## Tu Excel actual (una hoja por categoría)
El importador lo reconoce solo. Lo que hace:
- **Cada hoja es una categoría.** El nombre puede no ser igual al de la categoría (ej. «CAJAS DIRECCIÓN» → *Cajas de dirección*, «PASTILLAS FRENOS» → *Pastillas de freno*, «GUARDA POLVOS» → *Guardapolvos*). Las hojas `MENU`, `Instrucciones` y `Listas` se saltan.
- **Los encabezados** se buscan en las primeras 10 filas (los tuyos están en la fila 4). La primera columna es la APLICACIÓN aunque se llame «RODAMIENTOS». «MARCA AMORTIGUADOR» se entiende como MARCA.
- **Precio:** si hay PRECIO BRUTO se usa; si la hoja solo trae PRECIO NETO (pastillas, discos, topes, guardapolvos…), ese es el costo. **DESCUENTO, PRECIO + IVA, UTILIDAD y PRECIO VENTA no se leen**: el sistema los calcula (el descuento sale del proveedor, en Configuración).
- **%UTILIDAD:** si es igual a la utilidad general (45 %) el producto **sigue la configuración**; si es distinto, queda como utilidad propia.
- **Sin columna de referencia** (grasa, líquido de frenos): la aplicación identifica el producto. Una referencia escrita encima del encabezado (como en *Pastillas*) se reconoce.
- **Posición y lado mezclados:** «DEL IZQ», «DEL », «TRAS» escrito en la columna de lado, «IZQ-DER» se separan solos. Lo ambiguo («DEL Y TRAS», «?») **no se adivina**: va al reporte de errores para que lo decidas.
- **Columnas extra** (MEDIDAS, CALIDAD, M/H): se suman al final de la aplicación (ej. `CHEVROLET SPARK · CALIDAD PREMIUM`).
- **Filas vacías con fórmulas** (cantidad y precio en 0, sin marca ni referencia) se ignoran; la vista previa dice cuántas fueron.
- **Cantidad vacía = 0.** Los productos nuevos entran con el movimiento *Inventario inicial*.
- **PROVEEDOR:** tu Excel no lo trae, así que los productos quedan **sin proveedor**. Si quieres asignarlos, agrega una columna `PROVEEDOR` en las hojas (el proveedor debe existir antes en *Configuración › Proveedores*).
- Los errores salen con el nombre de la hoja (`Hoja AMORTIGUADORES: …`).

**Resultado de la prueba con tu archivo (2026-11-27):** 1.670 filas con datos; 1.594 entran bien; 76 darían error por datos que hay que decidir o completar: 39 sin PRECIO BRUTO, 20 productos repetidos (misma categoría + marca + referencia), 14 sin marca, algunas posiciones dudosas y unos textos demasiado largos.

## Plantilla estándar
- **Obligatorias:** CATEGORÍA, MARCA, REFERENCIA, APLICACIÓN, CANTIDAD y PRECIO BRUTO (el costo de la lista del proveedor).
- **Categoría:** debe existir (las 31 del Excel original ya están). No se crean al importar.
- **Marca y ubicación:** si no existen, se crean (la vista previa los lista). **Proveedor:** debe existir antes (se crea en *Configuración › Proveedores* con representante, teléfono y correo); si no existe, la fila va al reporte de errores.
- **Posición y lado obligatorios** para los productos NUEVOS de las categorías que los exigen (*Configuración › Categorías*). Referencia y aplicación se guardan en MAYÚSCULAS.
- **POSICIÓN y LADO:** deben ser valores de las listas de *Configuración › Posiciones / Lados*. Se aceptan las abreviaturas DEL, TRAS, SUP, INF, y «NA» o vacío significa «sin valor».
- **Dinero:** solo números, sin puntos, comas ni `$` (`300000`, no `300.000`).
- **Precio de venta:** no se escribe; el sistema lo calcula: PRECIO BRUTO − descuento del **proveedor** + **IVA** general + **utilidad**, redondeado.
- **UTILIDAD %** (opcional, `45%` o `0,45`): solo si ese producto debe tener una utilidad **propia**. Vacía = sigue la de su categoría (o la general).
- **LIBRO FISCAL** (opcional, `SI`/`X` o `NO`): si sus ventas se escriben en el libro fiscal. Vacía = no va (en productos que ya existen, vacía no cambia lo que tengan).
- **STOCK OBJETIVO** (opcional): las unidades que quieres tener; vacío = 2. No puede ser menor que STOCK MÍNIMO.
- **Mismo repuesto, otro proveedor:** es otro producto (identidad = categoría + marca + referencia + proveedor).
- **Sin proveedor no se repite:** una fila SIN proveedor no crea un repuesto (misma categoría + marca + referencia) que ya exista con algún proveedor, ni uno que otra fila del archivo traiga con proveedor: va al reporte de errores pidiendo escribir el PROVEEDOR. Si ya existe sin proveedor, la fila lo actualiza.
- **Asignar proveedores por Excel:** si un producto existente no tiene proveedor y subes una fila con la misma categoría + marca + referencia y un PROVEEDOR, el producto recibe ese proveedor (no se duplica).
- **Producto existente** (mismo SKU, o misma categoría + marca + referencia + proveedor): se actualiza, nunca se duplica.
- **Stock:** productos nuevos entran con movimiento *Inventario inicial*. En los existentes el stock no se toca salvo que marques «actualizar stock» (queda un movimiento de *Ajuste* con motivo «Importación»).
- Columnas que no son de la plantilla se ignoran y se avisa.
