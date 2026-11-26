-- M-5 de AUDITORIA.md: un movimiento de caja solo se puede ANULAR, una vez. La regla anterior solo vigilaba valor, día, cuenta
-- y tipo, así que en la base se podía «des-anular» un movimiento o cambiarlo a otra venta, factura, grupo u origen.
-- Ahora: todas las columnas quedan congeladas salvo las tres de anulación, que solo pasan de vacías a llenas, una vez.
-- (No se reconstruye ninguna tabla: solo cambia este trigger.)
DROP TRIGGER IF EXISTS "CashEntry_immutable";

CREATE TRIGGER "CashEntry_immutable"
BEFORE UPDATE ON "CashEntry"
WHEN NEW."amount" IS NOT OLD."amount"
  OR NEW."day" IS NOT OLD."day"
  OR NEW."accountId" IS NOT OLD."accountId"
  OR NEW."type" IS NOT OLD."type"
  OR NEW."note" IS NOT OLD."note"
  OR NEW."groupId" IS NOT OLD."groupId"
  OR NEW."source" IS NOT OLD."source"
  OR NEW."saleId" IS NOT OLD."saleId"
  OR NEW."mechanicId" IS NOT OLD."mechanicId"
  OR NEW."payableId" IS NOT OLD."payableId"
  OR NEW."createdById" IS NOT OLD."createdById"
  OR NEW."createdAt" IS NOT OLD."createdAt"
  -- Ya anulado: no cambia nada más (no se «des-anula» ni se cambia el motivo).
  OR OLD."voidedAt" IS NOT NULL
  -- Aún sin anular: las columnas de anulación solo cambian junto con voidedAt (la anulación misma).
  OR (NEW."voidedAt" IS NULL AND (NEW."voidedById" IS NOT OLD."voidedById" OR NEW."voidReason" IS NOT OLD."voidReason"))
BEGIN
  SELECT RAISE(ABORT, 'CashEntry solo se puede anular (una vez), no editar');
END;
