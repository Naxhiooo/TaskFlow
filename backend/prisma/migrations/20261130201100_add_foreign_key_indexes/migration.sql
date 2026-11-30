-- Indexes for the foreign keys that had none: PostgreSQL does not create them, and neither does Prisma. They serve
-- the lookups by project, task or user, and the cascades when a project, task or user is deleted.
--
-- IF NOT EXISTS lets a large production database build them first without locking writes, with
-- CREATE INDEX CONCURRENTLY and these same names, run one by one outside a transaction; this migration then
-- finds them and changes nothing.

-- CreateIndex
CREATE INDEX IF NOT EXISTS "comments_task_id_idx" ON "comments"("task_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "comments_author_id_idx" ON "comments"("author_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "email_verifications_user_id_idx" ON "email_verifications"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "labels_project_id_idx" ON "labels"("project_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "project_invitations_project_id_idx" ON "project_invitations"("project_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "project_members_user_id_idx" ON "project_members"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "task_assignees_user_id_idx" ON "task_assignees"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "task_labels_label_id_idx" ON "task_labels"("label_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "tasks_project_id_idx" ON "tasks"("project_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "tasks_creator_id_idx" ON "tasks"("creator_id");
