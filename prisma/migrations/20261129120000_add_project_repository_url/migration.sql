-- Additive change: existing projects keep all their data and get NULL
-- (shown as "Not Connected" in the UI).
-- AlterTable
ALTER TABLE "Project" ADD COLUMN "repositoryUrl" TEXT;
