-- GitHub sync fields on PullRequest. Purely additive: every new column is
-- nullable or has a default, so existing pull requests keep working and start
-- as NOT_SYNCED. Plain ADD COLUMN (no table rebuild, no data copied).
ALTER TABLE "PullRequest" ADD COLUMN "githubPrNumber" INTEGER;
ALTER TABLE "PullRequest" ADD COLUMN "githubUrl" TEXT;
ALTER TABLE "PullRequest" ADD COLUMN "githubSyncStatus" TEXT NOT NULL DEFAULT 'NOT_SYNCED';
ALTER TABLE "PullRequest" ADD COLUMN "githubSyncError" TEXT;
ALTER TABLE "PullRequest" ADD COLUMN "githubSyncedAt" DATETIME;
