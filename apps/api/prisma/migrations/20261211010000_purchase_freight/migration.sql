-- Fletes de la mercancía recibida (2026-12-11, decisión del usuario): se suman con su IVA a la factura del pedido y son gasto del
-- día en que llegó la mercancía. Solo crea una tabla nueva (no reconstruye ninguna otra).

-- CreateTable
CREATE TABLE "PurchaseFreight" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "purchaseOrderId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "freight" INTEGER NOT NULL,
    "iva" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PurchaseFreight_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PurchaseFreight_day_idx" ON "PurchaseFreight"("day");

-- CreateIndex
CREATE INDEX "PurchaseFreight_purchaseOrderId_idx" ON "PurchaseFreight"("purchaseOrderId");

-- Un flete es positivo y su total es flete + IVA.
CREATE TRIGGER "PurchaseFreight_valid_insert"
BEFORE INSERT ON "PurchaseFreight"
WHEN NEW."freight" <= 0 OR NEW."iva" < 0 OR NEW."amount" <> NEW."freight" + NEW."iva"
BEGIN
  SELECT RAISE(ABORT, 'Flete inválido: debe ser > 0 y su total = flete + IVA');
END;

-- Es un gasto ya contado en el cierre: no se edita ni se borra.
CREATE TRIGGER "PurchaseFreight_no_update"
BEFORE UPDATE ON "PurchaseFreight"
BEGIN
  SELECT RAISE(ABORT, 'PurchaseFreight es de solo inserción');
END;

CREATE TRIGGER "PurchaseFreight_no_delete"
BEFORE DELETE ON "PurchaseFreight"
BEGIN
  SELECT RAISE(ABORT, 'PurchaseFreight es de solo inserción');
END;
