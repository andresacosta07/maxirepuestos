-- Repuestos comprados por fuera para revenderlos (2026-12-03): la línea de venta guarda de qué cuenta salió la plata de la compra.
-- El costo de la compra va en la columna "unitCost" que ya existía. El tipo de línea (OUTSIDE_PART) y los tipos de movimiento de
-- caja (PART_PURCHASE, PART_RETURN) y el origen SALE son texto: no necesitan cambio en la base.
-- Es solo una columna nueva sin relación: no se reconstruye la tabla y se conservan sus triggers (SaleLine_valid_insert,
-- SaleLine_no_update y SaleLine_no_delete).
ALTER TABLE "SaleLine" ADD COLUMN "purchaseAccountId" TEXT;
