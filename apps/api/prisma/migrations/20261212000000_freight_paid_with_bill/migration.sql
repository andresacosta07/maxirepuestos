-- El flete es gasto el día en que queda PAGADA la factura del pedido que lo lleva (`payableId`) (2026-12-12, decisión del usuario):
-- - Pedido DE CONTADO: el flete ya va dentro de lo que se pagó al pedir (no se crea factura aparte): cuenta el día de ese pago.
-- - Pedido A CRÉDITO: el flete se suma a la factura del pedido: cuenta el día en que se termina de pagar.
-- `payableId` NULL = gasto del día en que llegó la mercancía (contado pagado en un mes ya cerrado, que no se reescribe).
-- Solo agrega una columna (no reconstruye la tabla).

-- AlterTable
ALTER TABLE "PurchaseFreight" ADD COLUMN "payableId" TEXT;

-- CreateIndex
CREATE INDEX "PurchaseFreight_payableId_idx" ON "PurchaseFreight"("payableId");

-- Los fletes ya registrados: el trigger de solo inserción se quita un momento para llenar la columna y se vuelve a crear igual.
DROP TRIGGER "PurchaseFreight_no_update";

-- La factura del pedido que lleva el flete: se prefiere una vigente; entre ellas la de contado, luego la aparte «FLETE PEDIDO …» y
-- luego la más reciente. Si todas están anuladas queda la anulada (ese flete no se debe y no cuenta).
UPDATE "PurchaseFreight"
SET "payableId" = (
  SELECT p."id" FROM "Payable" p
  WHERE p."purchaseOrderId" = "PurchaseFreight"."purchaseOrderId"
  ORDER BY (p."status" <> 'VOID') DESC, (p."description" LIKE '%(DE CONTADO)') DESC, (p."description" LIKE 'FLETE PEDIDO%') DESC, p."createdAt" DESC
  LIMIT 1
);

CREATE TRIGGER "PurchaseFreight_no_update"
BEFORE UPDATE ON "PurchaseFreight"
BEGIN
  SELECT RAISE(ABORT, 'PurchaseFreight es de solo inserción');
END;
