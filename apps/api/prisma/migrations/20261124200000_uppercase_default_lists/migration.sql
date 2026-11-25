-- The default positions and sides were created with mixed case; every list item is kept in capitals (idempotent).
UPDATE "Position" SET "name" = UPPER("name");
UPDATE "Side" SET "name" = UPPER("name");
