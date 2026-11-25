-- Owner's decision (2026-11-25): PUNTAS no longer requires position nor side (it can still be changed in Configuración › Categorías).
UPDATE "Category" SET "requiresPosition" = false, "requiresSide" = false WHERE "nameKey" = 'puntas';
