ALTER TABLE "Canvas"
    ADD COLUMN "commentsRevision" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "versionsRevision" INTEGER NOT NULL DEFAULT 0;

CREATE FUNCTION bump_canvas_comment_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "Canvas" AS canvas
    SET "commentsRevision" = canvas."commentsRevision" + 1
    FROM "CanvasCommentThread" AS thread
    WHERE thread.id = NEW."threadId" AND canvas.id = thread."canvasId";
    RETURN NULL;
END;
$$;

CREATE TRIGGER canvas_comment_revision
AFTER INSERT OR UPDATE OF body, "mentionedUserIds", "editedAt", "deletedAt" ON "CanvasComment"
FOR EACH ROW EXECUTE FUNCTION bump_canvas_comment_revision();

CREATE FUNCTION bump_canvas_thread_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "Canvas"
    SET "commentsRevision" = "commentsRevision" + 1
    WHERE id = NEW."canvasId";
    RETURN NULL;
END;
$$;

CREATE TRIGGER canvas_thread_revision
AFTER UPDATE OF "resolvedAt" ON "CanvasCommentThread"
FOR EACH ROW WHEN (
    OLD."resolvedAt" IS DISTINCT FROM NEW."resolvedAt"
    OR OLD."resolvedById" IS DISTINCT FROM NEW."resolvedById"
)
EXECUTE FUNCTION bump_canvas_thread_revision();

CREATE FUNCTION bump_canvas_version_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "Canvas"
    SET "versionsRevision" = "versionsRevision" + 1
    WHERE id = NEW."canvasId";
    RETURN NULL;
END;
$$;

CREATE TRIGGER canvas_version_revision
AFTER INSERT ON "CanvasVersion"
FOR EACH ROW EXECUTE FUNCTION bump_canvas_version_revision();
