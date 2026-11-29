-- Each project has its own repository: no two projects may share a URL.
-- Data safety: values are compared lower-case (GitHub owner/repository names
-- are case-insensitive), so existing values are lower-cased first. NULLs
-- (projects without a repository) are not affected by the unique index.
UPDATE "Project" SET "repositoryUrl" = lower("repositoryUrl") WHERE "repositoryUrl" IS NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Project_repositoryUrl_key" ON "Project"("repositoryUrl");
