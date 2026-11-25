-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN "contactName" TEXT;
ALTER TABLE "Supplier" ADD COLUMN "email" TEXT;
ALTER TABLE "Supplier" ADD COLUMN "phone" TEXT;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "skuPrefix" TEXT NOT NULL,
    "skuSeq" INTEGER NOT NULL DEFAULT 0,
    "requiresPosition" BOOLEAN NOT NULL DEFAULT false,
    "requiresSide" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Category" ("createdAt", "id", "isActive", "name", "nameKey", "skuPrefix", "skuSeq", "updatedAt") SELECT "createdAt", "id", "isActive", "name", "nameKey", "skuPrefix", "skuSeq", "updatedAt" FROM "Category";
DROP TABLE "Category";
ALTER TABLE "new_Category" RENAME TO "Category";
CREATE UNIQUE INDEX "Category_nameKey_key" ON "Category"("nameKey");
CREATE UNIQUE INDEX "Category_skuPrefix_key" ON "Category"("skuPrefix");
CREATE TABLE "new_Location" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "codeKey" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Location" ("code", "codeKey", "createdAt", "description", "id") SELECT "code", "codeKey", "createdAt", "description", "id" FROM "Location";
DROP TABLE "Location";
ALTER TABLE "new_Location" RENAME TO "Location";
CREATE UNIQUE INDEX "Location_codeKey_key" ON "Location"("codeKey");
CREATE TABLE "new_PurchaseOrderLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantityOrdered" INTEGER NOT NULL,
    "quantityReceived" INTEGER NOT NULL DEFAULT 0,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "unitCost" INTEGER,
    CONSTRAINT "PurchaseOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PurchaseOrderLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_PurchaseOrderLine" ("id", "orderId", "productId", "quantityOrdered", "quantityReceived", "unitCost") SELECT "id", "orderId", "productId", "quantityOrdered", "quantityReceived", "unitCost" FROM "PurchaseOrderLine";
DROP TABLE "PurchaseOrderLine";
ALTER TABLE "new_PurchaseOrderLine" RENAME TO "PurchaseOrderLine";
CREATE INDEX "PurchaseOrderLine_productId_idx" ON "PurchaseOrderLine"("productId");
CREATE UNIQUE INDEX "PurchaseOrderLine_orderId_productId_key" ON "PurchaseOrderLine"("orderId", "productId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- The rebuild of PurchaseOrderLine drops its triggers: recreate them.
CREATE TRIGGER "PurchaseOrderLine_valid_insert"
BEFORE INSERT ON "PurchaseOrderLine"
WHEN NEW."quantityOrdered" <= 0 OR NEW."quantityReceived" < 0
BEGIN
  SELECT RAISE(ABORT, 'Linea de pedido invalida: cantidad pedida > 0 y recibida >= 0');
END;

CREATE TRIGGER "PurchaseOrderLine_valid_update"
BEFORE UPDATE ON "PurchaseOrderLine"
WHEN NEW."quantityOrdered" <= 0 OR NEW."quantityReceived" < 0
BEGIN
  SELECT RAISE(ABORT, 'Linea de pedido invalida: cantidad pedida > 0 y recibida >= 0');
END;

-- Which categories need a position and/or a side (editable later in Configuracion > Categorias).
UPDATE "Category" SET "requiresPosition" = 1, "requiresSide" = 1
  WHERE "nameKey" IN ('puntas', 'ejes', 'munecos (bieletas)');
UPDATE "Category" SET "requiresPosition" = 1
  WHERE "nameKey" IN ('amortiguadores', 'rotulas', 'cilindros de freno', 'rodamientos', 'pastillas de freno', 'soportes amortiguador', 'discos y campanas', 'buje tijera', 'caucho barra estabilizadora', 'topes', 'bocin', 'guardapolvos');
UPDATE "Category" SET "requiresSide" = 1
  WHERE "nameKey" IN ('terminales', 'soportes motor');