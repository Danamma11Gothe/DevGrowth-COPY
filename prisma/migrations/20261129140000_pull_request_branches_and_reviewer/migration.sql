-- Pull request branches (From -> To) and assigned reviewer.
-- All three columns are nullable, so every existing pull request is copied
-- over unchanged (branches/reviewer simply empty).
-- SQLite cannot add a foreign key to an existing table, so Prisma rebuilds the
-- table: rows are copied into new_PullRequest, then it is renamed. Foreign keys
-- are switched off during the swap, so nothing cascades (review comments and
-- progress history keep pointing at the same pull request ids).
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PullRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "developerId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceBranch" TEXT,
    "targetBranch" TEXT,
    "reviewerId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PullRequest_developerId_fkey" FOREIGN KEY ("developerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PullRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PullRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_PullRequest" ("createdAt", "description", "developerId", "id", "number", "projectId", "status", "title", "updatedAt") SELECT "createdAt", "description", "developerId", "id", "number", "projectId", "status", "title", "updatedAt" FROM "PullRequest";
DROP TABLE "PullRequest";
ALTER TABLE "new_PullRequest" RENAME TO "PullRequest";
CREATE INDEX "PullRequest_developerId_idx" ON "PullRequest"("developerId");
CREATE INDEX "PullRequest_reviewerId_idx" ON "PullRequest"("reviewerId");
CREATE INDEX "PullRequest_projectId_status_idx" ON "PullRequest"("projectId", "status");
CREATE UNIQUE INDEX "PullRequest_projectId_number_key" ON "PullRequest"("projectId", "number");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

