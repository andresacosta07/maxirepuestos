-- The date printed on the supplier's invoice (optional). The libro fiscal uses it instead of the day the bill was registered.
ALTER TABLE "Payable" ADD COLUMN "invoiceDate" TEXT;
