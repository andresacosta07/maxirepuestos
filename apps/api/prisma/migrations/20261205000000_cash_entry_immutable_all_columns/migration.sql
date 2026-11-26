-- M-5 of AUDITORIA.md: a cash movement can only be VOIDED, once. The previous rule only watched amount, day, account and type,
-- so at database level a movement could be "un-voided" or moved to another sale, bill, group or source.
-- Now: every column except the three "voided" ones is frozen, and those three can only go from empty to filled, one time.
-- (No table is rebuilt: only this trigger changes.)
DROP TRIGGER IF EXISTS "CashEntry_immutable";

CREATE TRIGGER "CashEntry_immutable"
BEFORE UPDATE ON "CashEntry"
WHEN NEW."amount" IS NOT OLD."amount"
  OR NEW."day" IS NOT OLD."day"
  OR NEW."accountId" IS NOT OLD."accountId"
  OR NEW."type" IS NOT OLD."type"
  OR NEW."note" IS NOT OLD."note"
  OR NEW."groupId" IS NOT OLD."groupId"
  OR NEW."source" IS NOT OLD."source"
  OR NEW."saleId" IS NOT OLD."saleId"
  OR NEW."mechanicId" IS NOT OLD."mechanicId"
  OR NEW."payableId" IS NOT OLD."payableId"
  OR NEW."createdById" IS NOT OLD."createdById"
  OR NEW."createdAt" IS NOT OLD."createdAt"
  -- Already voided: nothing changes any more (no "un-void", no new reason).
  OR OLD."voidedAt" IS NOT NULL
  -- Not voided yet: the "voided" columns only change together with voidedAt (the void itself).
  OR (NEW."voidedAt" IS NULL AND (NEW."voidedById" IS NOT OLD."voidedById" OR NEW."voidReason" IS NOT OLD."voidReason"))
BEGIN
  SELECT RAISE(ABORT, 'CashEntry solo se puede anular (una vez), no editar');
END;
