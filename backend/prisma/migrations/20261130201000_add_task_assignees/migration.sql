-- Tasks moved from one assignee (tasks.assignee_id) to several (task_assignees), but no migration recorded the
-- change: the development database got the table with `prisma db push`. A database built with
-- `prisma migrate deploy` had neither the table nor the assignees, and the board, the stats, the permissions and
-- the seed failed on it.
--
-- A database that already has task_assignees (made with db push) must skip this migration, once:
--   npx prisma migrate resolve --applied 20261130201000_add_task_assignees

-- CreateTable
CREATE TABLE "task_assignees" (
    "task_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "task_assignees_pkey" PRIMARY KEY ("task_id","user_id")
);

-- AddForeignKey
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep each task's assignee, now in the new table, before the old column goes.
INSERT INTO "task_assignees" ("task_id", "user_id")
SELECT "id", "assignee_id" FROM "tasks" WHERE "assignee_id" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_assignee_id_fkey";

-- AlterTable
ALTER TABLE "tasks" DROP COLUMN "assignee_id";
