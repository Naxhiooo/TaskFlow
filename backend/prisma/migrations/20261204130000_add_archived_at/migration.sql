-- Reversible deletion (F86): deleting a project or a task archives it. Archived rows are hidden everywhere, can be
-- restored, and the daily job purges them 30 days later; the indexes serve that purge.

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "archived_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "archived_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "projects_archived_at_idx" ON "projects"("archived_at");

-- CreateIndex
CREATE INDEX "tasks_archived_at_idx" ON "tasks"("archived_at");
