-- Lotes de mercancía (decisión del usuario 2026-12-11): cada entrada guarda su costo real y las salidas toman primero del lote
-- más antiguo (PEPS). Solo crea tablas nuevas: la tabla Product no se reconstruye (conserva sus triggers).

-- CreateTable
CREATE TABLE "StockLot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "movementId" TEXT,
    "costGross" INTEGER,
    "costNet" INTEGER,
    "costWithIva" INTEGER,
    "quantityIn" INTEGER NOT NULL,
    "quantityLeft" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockLot_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StockLotMove" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lotId" TEXT NOT NULL,
    "movementId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockLotMove_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "StockLot" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StockLotMove_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "StockMovement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "StockLot_productId_quantityLeft_idx" ON "StockLot"("productId", "quantityLeft");

-- CreateIndex
CREATE INDEX "StockLotMove_lotId_idx" ON "StockLotMove"("lotId");

-- CreateIndex
CREATE INDEX "StockLotMove_movementId_idx" ON "StockLotMove"("movementId");

-- El stock que ya hay queda como UN lote por producto (OPENING), con el costo que tiene hoy el producto: ningún precio cambia.
-- Su fecha es la de creación del producto, para que siempre sea el lote más antiguo.
INSERT INTO "StockLot" ("id", "productId", "source", "movementId", "costGross", "costNet", "costWithIva", "quantityIn", "quantityLeft", "createdAt")
SELECT lower(hex(randomblob(12))), "id", 'OPENING', NULL, "costGross", "costNet", "costWithIva", "stockOnHand", "stockOnHand", "createdAt"
FROM "Product" WHERE "stockOnHand" > 0;

-- Un lote nunca queda con unidades negativas ni con más de las que entraron.
CREATE TRIGGER "StockLot_valid_insert"
BEFORE INSERT ON "StockLot"
WHEN NEW."quantityIn" <= 0 OR NEW."quantityLeft" < 0 OR NEW."quantityLeft" > NEW."quantityIn"
BEGIN
  SELECT RAISE(ABORT, 'Lote inválido: la cantidad debe ser > 0 y lo que queda entre 0 y lo que entró');
END;

-- Solo cambian lo que queda y (al corregir el precio bruto del producto) los costos; nunca el producto ni lo que entró.
CREATE TRIGGER "StockLot_valid_update"
BEFORE UPDATE ON "StockLot"
WHEN NEW."quantityLeft" < 0 OR NEW."quantityLeft" > NEW."quantityIn" OR NEW."quantityIn" <> OLD."quantityIn" OR NEW."productId" <> OLD."productId"
BEGIN
  SELECT RAISE(ABORT, 'Lote inválido: lo que queda debe estar entre 0 y lo que entró');
END;

CREATE TRIGGER "StockLot_no_delete"
BEFORE DELETE ON "StockLot"
BEGIN
  SELECT RAISE(ABORT, 'StockLot no se borra');
END;

CREATE TRIGGER "StockLotMove_no_update"
BEFORE UPDATE ON "StockLotMove"
BEGIN
  SELECT RAISE(ABORT, 'StockLotMove es de solo inserción');
END;

CREATE TRIGGER "StockLotMove_no_delete"
BEFORE DELETE ON "StockLotMove"
BEGIN
  SELECT RAISE(ABORT, 'StockLotMove es de solo inserción');
END;
