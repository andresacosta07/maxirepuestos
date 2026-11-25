-- CreateTable
CREATE TABLE "Position" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Side" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- Default lists (editable in Configuración). Existing product values are mapped below.
INSERT INTO "Position" ("id", "name", "nameKey", "updatedAt") VALUES
  (lower(hex(randomblob(12))), 'Delantera', 'delantera', CURRENT_TIMESTAMP),
  (lower(hex(randomblob(12))), 'Trasera', 'trasera', CURRENT_TIMESTAMP),
  (lower(hex(randomblob(12))), 'Superior', 'superior', CURRENT_TIMESTAMP),
  (lower(hex(randomblob(12))), 'Inferior', 'inferior', CURRENT_TIMESTAMP);

INSERT INTO "Side" ("id", "name", "nameKey", "updatedAt") VALUES
  (lower(hex(randomblob(12))), 'IZQ', 'izq', CURRENT_TIMESTAMP),
  (lower(hex(randomblob(12))), 'DER', 'der', CURRENT_TIMESTAMP),
  (lower(hex(randomblob(12))), 'IZQ/DER', 'izq/der', CURRENT_TIMESTAMP);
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
    "positionId" TEXT,
    "sideId" TEXT,
    "attributes" TEXT,
    "costGross" INTEGER,
    "marginPct" REAL,
    "costNet" INTEGER,
    "costWithIva" INTEGER,
    "salePrice" INTEGER NOT NULL DEFAULT 0,
    "profitAmount" INTEGER,
    "profitPct" REAL,
    "stockOnHand" INTEGER NOT NULL DEFAULT 0,
    "stockMin" INTEGER NOT NULL DEFAULT 1,
    "targetStock" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "searchText" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Product_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "Position" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Product_sideId_fkey" FOREIGN KEY ("sideId") REFERENCES "Side" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("applicationText", "attributes", "barcode", "brandId", "categoryId", "costGross", "costNet", "costWithIva", "createdAt", "id", "isActive", "manufacturerRef", "marginPct", "profitAmount", "profitPct", "refKey", "salePrice", "searchText", "sku", "stockMin", "stockOnHand", "supplierId", "targetStock", "updatedAt", "positionId", "sideId") SELECT "applicationText", "attributes", "barcode", "brandId", "categoryId", "costGross", "costNet", "costWithIva", "createdAt", "id", "isActive", "manufacturerRef", "marginPct", "profitAmount", "profitPct", "refKey", "salePrice", "searchText", "sku", "stockMin", "stockOnHand", "supplierId", "targetStock", "updatedAt", (SELECT "id" FROM "Position" WHERE "nameKey" = CASE UPPER(TRIM("position")) WHEN 'DEL' THEN 'delantera' WHEN 'DELANTERA' THEN 'delantera' WHEN 'TRAS' THEN 'trasera' WHEN 'TRASERA' THEN 'trasera' WHEN 'SUP' THEN 'superior' WHEN 'SUPERIOR' THEN 'superior' WHEN 'INF' THEN 'inferior' WHEN 'INFERIOR' THEN 'inferior' END), (SELECT "id" FROM "Side" WHERE "nameKey" = CASE UPPER(TRIM("side")) WHEN 'DER' THEN 'der' WHEN 'IZQ' THEN 'izq' WHEN 'IZQ/DER' THEN 'izq/der' END) FROM "Product";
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
CREATE UNIQUE INDEX "Position_nameKey_key" ON "Position"("nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "Side_nameKey_key" ON "Side"("nameKey");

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