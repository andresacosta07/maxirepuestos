-- CreateTable
CREATE TABLE "CashSettings" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'main',
    "openingDate" TEXT,
    "lunchAmount" INTEGER NOT NULL DEFAULT 10000,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AccountOpening" (
    "accountId" TEXT NOT NULL PRIMARY KEY,
    "amount" INTEGER NOT NULL,
    CONSTRAINT "AccountOpening_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CashEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "day" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "note" TEXT,
    "groupId" TEXT,
    "source" TEXT NOT NULL,
    "saleId" TEXT,
    "mechanicId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" DATETIME,
    "voidedById" TEXT,
    "voidReason" TEXT,
    CONSTRAINT "CashEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashEntry_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CashEntry_mechanicId_fkey" FOREIGN KEY ("mechanicId") REFERENCES "Mechanic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CashEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CashDay" (
    "day" TEXT NOT NULL PRIMARY KEY,
    "status" TEXT NOT NULL,
    "closedAt" DATETIME,
    "closedById" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "totalAsset" INTEGER,
    "discrepancy" INTEGER,
    CONSTRAINT "CashDay_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CashCloseLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "day" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "openingBalance" INTEGER NOT NULL,
    "salesIn" INTEGER NOT NULL,
    "otherIn" INTEGER NOT NULL,
    "out" INTEGER NOT NULL,
    "expected" INTEGER NOT NULL,
    "counted" INTEGER NOT NULL,
    "difference" INTEGER NOT NULL,
    CONSTRAINT "CashCloseLine_day_fkey" FOREIGN KEY ("day") REFERENCES "CashDay" ("day") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashCloseLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CashEntry_day_idx" ON "CashEntry"("day");

-- CreateIndex
CREATE INDEX "CashEntry_accountId_day_idx" ON "CashEntry"("accountId", "day");

-- CreateIndex
CREATE INDEX "CashEntry_groupId_idx" ON "CashEntry"("groupId");

-- CreateIndex
CREATE INDEX "CashEntry_saleId_idx" ON "CashEntry"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "CashCloseLine_day_accountId_key" ON "CashCloseLine"("day", "accountId");

-- The settings row always exists (lunch amount; the opening date is set when the books start).
INSERT INTO "CashSettings" ("id", "lunchAmount", "updatedAt") VALUES ('main', 10000, CURRENT_TIMESTAMP);

-- Manual SQL: the ledger rules enforced by the database as well (the services validate first).
CREATE TRIGGER "CashEntry_valid_insert"
BEFORE INSERT ON "CashEntry"
WHEN NEW."amount" = 0
BEGIN
  SELECT RAISE(ABORT, 'Movimiento de caja inválido: el valor no puede ser 0');
END;

CREATE TRIGGER "CashEntry_no_delete"
BEFORE DELETE ON "CashEntry"
BEGIN
  SELECT RAISE(ABORT, 'CashEntry no se borra: se anula');
END;

-- Only the "voided" columns may change.
CREATE TRIGGER "CashEntry_immutable"
BEFORE UPDATE ON "CashEntry"
WHEN NEW."amount" <> OLD."amount" OR NEW."day" <> OLD."day" OR NEW."accountId" <> OLD."accountId" OR NEW."type" <> OLD."type"
BEGIN
  SELECT RAISE(ABORT, 'CashEntry solo se puede anular, no editar');
END;

CREATE TRIGGER "CashDay_no_delete"
BEFORE DELETE ON "CashDay"
BEGIN
  SELECT RAISE(ABORT, 'CashDay no se borra: se reabre');
END;
