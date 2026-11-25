-- AlterTable
ALTER TABLE "CashEntry" ADD COLUMN "payableId" TEXT;

-- CreateTable
CREATE TABLE "Payable" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "supplierId" TEXT,
    "purchaseOrderId" TEXT,
    "recurringId" TEXT,
    "period" TEXT,
    "amount" INTEGER NOT NULL,
    "paidTotal" INTEGER NOT NULL DEFAULT 0,
    "dueDate" TEXT,
    "status" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" DATETIME,
    "voidReason" TEXT,
    CONSTRAINT "Payable_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Payable_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RecurringBill" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "dueDay" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "Payable_status_dueDate_idx" ON "Payable"("status", "dueDate");

-- CreateIndex
CREATE INDEX "Payable_supplierId_idx" ON "Payable"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "Payable_recurringId_period_key" ON "Payable"("recurringId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringBill_nameKey_key" ON "RecurringBill"("nameKey");

-- CreateIndex
CREATE INDEX "CashEntry_payableId_idx" ON "CashEntry"("payableId");

-- Manual SQL: money rules enforced by the database as well (the services validate first).
CREATE TRIGGER "Payable_valid_insert"
BEFORE INSERT ON "Payable"
WHEN NEW."amount" <= 0 OR NEW."paidTotal" < 0 OR NEW."paidTotal" > NEW."amount"
BEGIN
  SELECT RAISE(ABORT, 'Factura inválida: el valor debe ser > 0 y lo pagado no puede superarlo');
END;

CREATE TRIGGER "Payable_valid_update"
BEFORE UPDATE ON "Payable"
WHEN NEW."amount" <= 0 OR NEW."paidTotal" < 0 OR NEW."paidTotal" > NEW."amount"
BEGIN
  SELECT RAISE(ABORT, 'Factura inválida: el valor debe ser > 0 y lo pagado no puede superarlo');
END;

CREATE TRIGGER "Payable_no_delete"
BEFORE DELETE ON "Payable"
BEGIN
  SELECT RAISE(ABORT, 'Payable no se borra: se anula');
END;

CREATE TRIGGER "RecurringBill_valid_insert"
BEFORE INSERT ON "RecurringBill"
WHEN NEW."amount" <= 0 OR NEW."dueDay" < 1 OR NEW."dueDay" > 28
BEGIN
  SELECT RAISE(ABORT, 'Factura fija inválida: valor > 0 y día entre 1 y 28');
END;

CREATE TRIGGER "RecurringBill_valid_update"
BEFORE UPDATE ON "RecurringBill"
WHEN NEW."amount" <= 0 OR NEW."dueDay" < 1 OR NEW."dueDay" > 28
BEGIN
  SELECT RAISE(ABORT, 'Factura fija inválida: valor > 0 y día entre 1 y 28');
END;
