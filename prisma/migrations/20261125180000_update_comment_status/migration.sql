-- CommentStatus enum is stored as TEXT in SQLite, so no column change is needed.
-- Data safety: map the removed ADDRESSED value to OPEN (it was "fixed, awaiting reviewer check").
UPDATE "ReviewComment" SET "status" = 'OPEN' WHERE "status" = 'ADDRESSED';

-- DropIndex
DROP INDEX "ReviewComment_categoryId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "LearningResource_categoryId_url_key" ON "LearningResource"("categoryId", "url");

-- CreateIndex
CREATE INDEX "ReviewComment_categoryId_pullRequestId_idx" ON "ReviewComment"("categoryId", "pullRequestId");

