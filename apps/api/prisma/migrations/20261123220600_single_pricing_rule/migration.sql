-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PricingRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "supplierId" TEXT,
    "categoryId" TEXT,
    "discountPct" REAL,
    "marginPct" REAL,
    "ivaPct" REAL,
    "roundingRule" TEXT,
    "updatedBy" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PricingRule_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PricingRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_PricingRule" ("categoryId", "discountPct", "id", "ivaPct", "marginPct", "roundingRule", "supplierId", "updatedAt", "updatedBy") SELECT "categoryId", "discountPct", "id", "ivaPct", "marginPct", "roundingRule", "supplierId", "updatedAt", "updatedBy" FROM "PricingRule";
DROP TABLE "PricingRule";
ALTER TABLE "new_PricingRule" RENAME TO "PricingRule";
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
    CONSTRAINT "Product_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("applicationText", "attributes", "barcode", "brandId", "categoryId", "costGross", "costNet", "costWithIva", "createdAt", "id", "isActive", "manufacturerRef", "marginPct", "position", "profitAmount", "profitPct", "refKey", "salePrice", "searchText", "side", "sku", "stockMin", "stockOnHand", "supplierId", "targetStock", "updatedAt") SELECT "applicationText", "attributes", "barcode", "brandId", "categoryId", "costGross", "costNet", "costWithIva", "createdAt", "id", "isActive", "manufacturerRef", "marginPct", "position", "profitAmount", "profitPct", "refKey", "salePrice", "searchText", "side", "sku", "stockMin", "stockOnHand", "supplierId", "targetStock", "updatedAt" FROM "Product";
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

-- The general rule no longer has a discount (discounts belong to suppliers).
UPDATE "PricingRule" SET "discountPct" = NULL WHERE "supplierId" IS NULL AND "categoryId" IS NULL;