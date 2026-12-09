-- One pending invitation per project and address (F37). The service looks for a pending one before creating
-- another, but two invitations sent at the same moment could both pass that check; this index makes the second fail.
-- Prisma 5 cannot declare a partial index in schema.prisma, and its diff ignores this one, so the check that the
-- migrations produce exactly the schema still passes. Accepted and declined invitations stay out of the index.

-- Duplicates made before: keep the newest pending invitation of each project and address, and drop the bell
-- notifications that offered to accept the others.
WITH "duplicates" AS (
  DELETE FROM "project_invitations" AS "older"
  USING "project_invitations" AS "newer"
  WHERE "older"."status" = 'PENDING' AND "newer"."status" = 'PENDING'
    AND "older"."project_id" = "newer"."project_id" AND "older"."email" = "newer"."email"
    AND ("older"."created_at", "older"."id") < ("newer"."created_at", "newer"."id")
  RETURNING "older"."id"
)
DELETE FROM "notifications"
WHERE "type" = 'project.invited' AND "metadata"->>'invitationId' IN (SELECT "id" FROM "duplicates");

-- CreateIndex
CREATE UNIQUE INDEX "project_invitations_pending_project_id_email_key"
  ON "project_invitations"("project_id", "email") WHERE "status" = 'PENDING';
