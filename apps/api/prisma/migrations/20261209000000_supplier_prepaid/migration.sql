-- Proveedor de contado (2026-12-09, decisión del usuario): no da crédito y sus pedidos se pagan al hacerlos.
-- Se agrega la columna sin reconstruir la tabla (los proveedores existentes quedan a crédito, como hasta ahora).
ALTER TABLE "Supplier" ADD COLUMN "prepaid" BOOLEAN NOT NULL DEFAULT false;
