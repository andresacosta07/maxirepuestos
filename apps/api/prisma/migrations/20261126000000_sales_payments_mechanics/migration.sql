-- CreateTable
CREATE TABLE "Mechanic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PaymentAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Sale" (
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
    "status" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" DATETIME,
    "voidedById" TEXT,
    "voidReason" TEXT,
    CONSTRAINT "Sale_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Sale_mechanicId_fkey" FOREIGN KEY ("mechanicId") REFERENCES "Mechanic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Sale_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SaleLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "productId" TEXT,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "lineTotal" INTEGER NOT NULL,
    "unitCost" INTEGER,
    "listPrice" INTEGER,
    "mechanicShare" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SaleLine_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SaleLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SalePayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalePayment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SalePayment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SalePayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Mechanic_nameKey_key" ON "Mechanic"("nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAccount_nameKey_key" ON "PaymentAccount"("nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_number_key" ON "Sale"("number");

-- CreateIndex
CREATE INDEX "Sale_createdAt_idx" ON "Sale"("createdAt");

-- CreateIndex
CREATE INDEX "Sale_status_createdAt_idx" ON "Sale"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Sale_customerPhone_idx" ON "Sale"("customerPhone");

-- CreateIndex
CREATE INDEX "Sale_vehiclePlate_idx" ON "Sale"("vehiclePlate");

-- CreateIndex
CREATE INDEX "SaleLine_saleId_idx" ON "SaleLine"("saleId");

-- CreateIndex
CREATE INDEX "SaleLine_productId_idx" ON "SaleLine"("productId");

-- CreateIndex
CREATE INDEX "SalePayment_saleId_idx" ON "SalePayment"("saleId");

-- CreateIndex
CREATE INDEX "SalePayment_accountId_createdAt_idx" ON "SalePayment"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "SalePayment_createdAt_idx" ON "SalePayment"("createdAt");

-- Default payment accounts (the owner's: cash, Cuenta Juan, Nequi Andres, Nequi Arturo and Mercado Libre).
INSERT INTO "PaymentAccount" ("id", "name", "nameKey", "kind", "isActive", "sortOrder") VALUES
  ('acct-efectivo', 'Efectivo', 'efectivo', 'CASH', true, 1),
  ('acct-cuenta-juan', 'Cuenta Juan', 'cuenta juan', 'DIGITAL', true, 2),
  ('acct-nequi-andres', 'Nequi Andres', 'nequi andres', 'DIGITAL', true, 3),
  ('acct-nequi-arturo', 'Nequi Arturo', 'nequi arturo', 'DIGITAL', true, 4),
  ('acct-mercado-libre', 'Mercado Libre', 'mercado libre', 'DIGITAL', true, 5);

-- Manual SQL: money rules enforced by the database as well (the services validate first).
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

CREATE TRIGGER "SaleLine_valid_insert"
BEFORE INSERT ON "SaleLine"
WHEN NEW."quantity" <= 0 OR NEW."unitPrice" < 0
BEGIN
  SELECT RAISE(ABORT, 'Línea de venta inválida: cantidad > 0 y precio >= 0');
END;

CREATE TRIGGER "SaleLine_no_update"
BEFORE UPDATE ON "SaleLine"
BEGIN
  SELECT RAISE(ABORT, 'SaleLine es de solo inserción');
END;

CREATE TRIGGER "SaleLine_no_delete"
BEFORE DELETE ON "SaleLine"
BEGIN
  SELECT RAISE(ABORT, 'SaleLine es de solo inserción');
END;

CREATE TRIGGER "SalePayment_valid_insert"
BEFORE INSERT ON "SalePayment"
WHEN NEW."amount" <= 0
BEGIN
  SELECT RAISE(ABORT, 'Pago inválido: el valor debe ser mayor a 0');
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
