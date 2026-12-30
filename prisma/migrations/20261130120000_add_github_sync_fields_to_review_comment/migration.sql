-- GitHub sync fields on ReviewComment. Purely additive: every new column is
-- nullable or has a default, so existing comments keep working and start as
-- NOT_SYNCED. Plain ADD COLUMN + CREATE INDEX (no table rebuild, no data copied).
ALTER TABLE "ReviewComment" ADD COLUMN "githubCommentId" TEXT;
ALTER TABLE "ReviewComment" ADD COLUMN "githubCommentUrl" TEXT;
ALTER TABLE "ReviewComment" ADD COLUMN "githubSyncStatus" TEXT NOT NULL DEFAULT 'NOT_SYNCED';
ALTER TABLE "ReviewComment" ADD COLUMN "githubSyncError" TEXT;
ALTER TABLE "ReviewComment" ADD COLUMN "githubSyncedAt" DATETIME;

CREATE INDEX "ReviewComment_githubCommentId_idx" ON "ReviewComment"("githubCommentId");
