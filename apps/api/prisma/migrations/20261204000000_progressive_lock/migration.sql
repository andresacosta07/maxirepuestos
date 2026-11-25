-- Progressive lock (M-2 of AUDITORIA.md): how many locks in a row each user had (10, 30, 60 minutes).
-- Only adds a column with a default: the User table is not rebuilt (it has no triggers) and no data changes.
ALTER TABLE "User" ADD COLUMN "lockLevel" INTEGER NOT NULL DEFAULT 0;
