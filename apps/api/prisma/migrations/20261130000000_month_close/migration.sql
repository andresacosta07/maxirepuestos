-- CreateTable
CREATE TABLE "MonthClose" (
    "month" TEXT NOT NULL PRIMARY KEY,
    "status" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "productsProfit" INTEGER NOT NULL,
    "usedParts" INTEGER NOT NULL,
    "laborShop" INTEGER NOT NULL,
    "commissions" INTEGER NOT NULL,
    "expenses" INTEGER NOT NULL,
    "discrepancy" INTEGER NOT NULL,
    "utility" INTEGER NOT NULL,
    "investmentKept" INTEGER NOT NULL,
    "sellerPay" INTEGER NOT NULL,
    "mechanicBonus" INTEGER NOT NULL,
    "ownerPay" INTEGER NOT NULL,
    "closedAt" DATETIME,
    "closedById" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CashSettings" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'main',
    "openingDate" TEXT,
    "lunchAmount" INTEGER NOT NULL DEFAULT 10000,
    "investmentKeep" INTEGER NOT NULL DEFAULT 500000,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_CashSettings" ("id", "lunchAmount", "openingDate", "updatedAt") SELECT "id", "lunchAmount", "openingDate", "updatedAt" FROM "CashSettings";
DROP TABLE "CashSettings";
ALTER TABLE "new_CashSettings" RENAME TO "CashSettings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- The month's payouts are never negative (the services validate first).
CREATE TRIGGER "MonthClose_valid_insert"
BEFORE INSERT ON "MonthClose"
WHEN NEW."sellerPay" < 0 OR NEW."mechanicBonus" < 0 OR NEW."ownerPay" < 0 OR NEW."investmentKept" < 0
BEGIN
  SELECT RAISE(ABORT, 'Cierre de mes inválido: los pagos no pueden ser negativos');
END;

CREATE TRIGGER "MonthClose_no_delete"
BEFORE DELETE ON "MonthClose"
BEGIN
  SELECT RAISE(ABORT, 'MonthClose no se borra: se reabre');
END;
