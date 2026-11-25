-- Libro fiscal: products that go to it, and the mark kept on each sale line at the moment of the sale.
ALTER TABLE "Product" ADD COLUMN "fiscalBook" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SaleLine" ADD COLUMN "fiscalBook" BOOLEAN NOT NULL DEFAULT false;

-- Owner's decision (2026-11-25): the products already loaded that HAVE a supplier go to the libro fiscal.
UPDATE "Product" SET "fiscalBook" = true WHERE "supplierId" IS NOT NULL;

-- The sales already made take the mark of their product (sale lines are append-only: the rule is lifted only for this backfill).
DROP TRIGGER "SaleLine_no_update";
UPDATE "SaleLine" SET "fiscalBook" = COALESCE((SELECT p."fiscalBook" FROM "Product" p WHERE p."id" = "SaleLine"."productId"), false)
WHERE "type" = 'PRODUCT';
CREATE TRIGGER "SaleLine_no_update"
BEFORE UPDATE ON "SaleLine"
BEGIN
  SELECT RAISE(ABORT, 'SaleLine es de solo inserción');
END;
