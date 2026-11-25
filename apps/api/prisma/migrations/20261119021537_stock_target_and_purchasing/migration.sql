-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "number" INTEGER NOT NULL,
    "supplierId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "notes" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" DATETIME,
    "cancelledAt" DATETIME,
    CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PurchaseOrderLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantityOrdered" INTEGER NOT NULL,
    "quantityReceived" INTEGER NOT NULL DEFAULT 0,
    "unitCost" INTEGER,
    CONSTRAINT "PurchaseOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PurchaseOrderLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Product" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sku" TEXT NOT NULL,
    "barcode" TEXT,
    "categoryId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "supplierId" TEXT,
    "manufacturerRef" TEXT NOT NULL,
    "refKey" TEXT NOT NULL,
    "applicationText" TEXT NOT NULL,
    "position" TEXT,
    "side" TEXT,
    "attributes" TEXT,
    "costGross" INTEGER,
    "discountPct" REAL,
    "marginPct" REAL,
    "ivaPct" REAL,
    "roundingRule" TEXT,
    "calcMethod" TEXT,
    "costNet" INTEGER,
    "costWithIva" INTEGER,
    "salePrice" INTEGER NOT NULL DEFAULT 0,
    "profitAmount" INTEGER,
    "profitPct" REAL,
    "isManualPrice" BOOLEAN NOT NULL DEFAULT false,
    "stockOnHand" INTEGER NOT NULL DEFAULT 0,
    "stockMin" INTEGER NOT NULL DEFAULT 1,
    "targetStock" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "searchText" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("applicationText", "attributes", "barcode", "brandId", "calcMethod", "categoryId", "costGross", "costNet", "costWithIva", "createdAt", "discountPct", "id", "isActive", "isManualPrice", "ivaPct", "manufacturerRef", "marginPct", "position", "profitAmount", "profitPct", "refKey", "roundingRule", "salePrice", "searchText", "side", "sku", "stockMin", "stockOnHand", "supplierId", "updatedAt") SELECT "applicationText", "attributes", "barcode", "brandId", "calcMethod", "categoryId", "costGross", "costNet", "costWithIva", "createdAt", "discountPct", "id", "isActive", "isManualPrice", "ivaPct", "manufacturerRef", "marginPct", "position", "profitAmount", "profitPct", "refKey", "roundingRule", "salePrice", "searchText", "side", "sku", "stockMin", "stockOnHand", "supplierId", "updatedAt" FROM "Product";
DROP TABLE "Product";
ALTER TABLE "new_Product" RENAME TO "Product";
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");
CREATE UNIQUE INDEX "Product_barcode_key" ON "Product"("barcode");
CREATE INDEX "Product_categoryId_idx" ON "Product"("categoryId");
CREATE INDEX "Product_brandId_idx" ON "Product"("brandId");
CREATE INDEX "Product_supplierId_idx" ON "Product"("supplierId");
CREATE INDEX "Product_salePrice_idx" ON "Product"("salePrice");
CREATE INDEX "Product_isActive_idx" ON "Product"("isActive");
CREATE INDEX "Product_stockOnHand_stockMin_idx" ON "Product"("stockOnHand", "stockMin");
CREATE UNIQUE INDEX "Product_categoryId_brandId_refKey_supplierId_key" ON "Product"("categoryId", "brandId", "refKey", "supplierId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_number_key" ON "PurchaseOrder"("number");

-- CreateIndex
CREATE INDEX "PurchaseOrder_supplierId_status_idx" ON "PurchaseOrder"("supplierId", "status");

-- CreateIndex
CREATE INDEX "PurchaseOrder_status_createdAt_idx" ON "PurchaseOrder"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_productId_idx" ON "PurchaseOrderLine"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrderLine_orderId_productId_key" ON "PurchaseOrderLine"("orderId", "productId");


-- Manual SQL (Prisma drops the triggers when it rebuilds "Product"): stock can never be negative.
CREATE TRIGGER "Product_stock_nonnegative_insert"
BEFORE INSERT ON "Product"
WHEN NEW."stockOnHand" < 0
BEGIN
  SELECT RAISE(ABORT, 'stockOnHand no puede ser negativo');
END;

CREATE TRIGGER "Product_stock_nonnegative_update"
BEFORE UPDATE OF "stockOnHand" ON "Product"
WHEN NEW."stockOnHand" < 0
BEGIN
  SELECT RAISE(ABORT, 'stockOnHand no puede ser negativo');
END;

-- Purchase order lines: valid quantities.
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
