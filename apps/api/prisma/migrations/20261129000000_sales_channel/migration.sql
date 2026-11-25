-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Sale" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "number" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "mechanicId" TEXT,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "vehiclePlate" TEXT,
    "vehicleModel" TEXT,
    "notes" TEXT,
    "searchText" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "laborTotal" INTEGER NOT NULL,
    "mechanicTotal" INTEGER NOT NULL,
    "paidTotal" INTEGER NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'SHOP',
    "commission" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" DATETIME,
    "voidedById" TEXT,
    "voidReason" TEXT,
    CONSTRAINT "Sale_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Sale_mechanicId_fkey" FOREIGN KEY ("mechanicId") REFERENCES "Mechanic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Sale_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Sale" ("createdAt", "customerName", "customerPhone", "id", "laborTotal", "mechanicId", "mechanicTotal", "notes", "number", "paidTotal", "searchText", "status", "total", "userId", "vehicleModel", "vehiclePlate", "voidReason", "voidedAt", "voidedById") SELECT "createdAt", "customerName", "customerPhone", "id", "laborTotal", "mechanicId", "mechanicTotal", "notes", "number", "paidTotal", "searchText", "status", "total", "userId", "vehicleModel", "vehiclePlate", "voidReason", "voidedAt", "voidedById" FROM "Sale";
DROP TABLE "Sale";
ALTER TABLE "new_Sale" RENAME TO "Sale";
CREATE UNIQUE INDEX "Sale_number_key" ON "Sale"("number");
CREATE INDEX "Sale_createdAt_idx" ON "Sale"("createdAt");
CREATE INDEX "Sale_status_createdAt_idx" ON "Sale"("status", "createdAt");
CREATE INDEX "Sale_customerPhone_idx" ON "Sale"("customerPhone");
CREATE INDEX "Sale_vehiclePlate_idx" ON "Sale"("vehiclePlate");
CREATE TABLE "new_SalePayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "fee" INTEGER NOT NULL DEFAULT 0,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalePayment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SalePayment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SalePayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_SalePayment" ("accountId", "amount", "createdAt", "id", "saleId", "userId") SELECT "accountId", "amount", "createdAt", "id", "saleId", "userId" FROM "SalePayment";
DROP TABLE "SalePayment";
ALTER TABLE "new_SalePayment" RENAME TO "SalePayment";
CREATE INDEX "SalePayment_saleId_idx" ON "SalePayment"("saleId");
CREATE INDEX "SalePayment_accountId_createdAt_idx" ON "SalePayment"("accountId", "createdAt");
CREATE INDEX "SalePayment_createdAt_idx" ON "SalePayment"("createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- Prisma rebuilds the Sale and SalePayment tables and DROPS their triggers: recreate them (same rules as the sales migration).
CREATE TRIGGER "Sale_valid_insert"
BEFORE INSERT ON "Sale"
WHEN NEW."total" <= 0 OR NEW."paidTotal" < 0 OR NEW."paidTotal" > NEW."total"
BEGIN
  SELECT RAISE(ABORT, 'Venta inválida: el total debe ser > 0 y lo pagado no puede superarlo');
END;

CREATE TRIGGER "Sale_valid_update"
BEFORE UPDATE ON "Sale"
WHEN NEW."paidTotal" < 0 OR NEW."paidTotal" > NEW."total"
BEGIN
  SELECT RAISE(ABORT, 'Venta inválida: lo pagado no puede superar el total');
END;

CREATE TRIGGER "Sale_no_delete"
BEFORE DELETE ON "Sale"
BEGIN
  SELECT RAISE(ABORT, 'Sale no se borra: se anula');
END;

CREATE TRIGGER "SalePayment_valid_insert"
BEFORE INSERT ON "SalePayment"
WHEN NEW."amount" <= 0 OR NEW."fee" < 0 OR NEW."fee" > NEW."amount"
BEGIN
  SELECT RAISE(ABORT, 'Pago inválido: el valor debe ser mayor a 0 y la comisión no puede superarlo');
END;

CREATE TRIGGER "SalePayment_no_update"
BEFORE UPDATE ON "SalePayment"
BEGIN
  SELECT RAISE(ABORT, 'SalePayment es de solo inserción');
END;

CREATE TRIGGER "SalePayment_no_delete"
BEFORE DELETE ON "SalePayment"
BEGIN
  SELECT RAISE(ABORT, 'SalePayment es de solo inserción');
END;
