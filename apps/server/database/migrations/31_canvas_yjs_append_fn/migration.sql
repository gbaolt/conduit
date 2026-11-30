-- Single-round-trip atomic append for canvas Yjs updates.
-- Preserves shared-lock ordering before BIGSERIAL allocation, duplicate-batch idempotency,
-- atomic rollback on already_seeded / CANVAS_YJS_SIZE_LIMIT / NOT_FOUND, and returns whether
-- background compaction or pruning should be checked.
CREATE OR REPLACE FUNCTION append_canvas_yjs(
  p_canvas_id TEXT,
  p_client_id BIGINT,
  p_batch_id TEXT,
  p_update BYTEA,
  p_seed BOOLEAN,
  p_max_bytes INTEGER,
  p_compaction_rows INTEGER,
  p_compaction_bytes INTEGER
) RETURNS TABLE(check_compaction BOOLEAN)
LANGUAGE plpgsql
AS $$
DECLARE
  v_id BIGINT;
  v_seeded INTEGER;
  v_reserved INTEGER;
  v_watermark BIGINT;
  v_unfolded INTEGER;
  v_prune_after TIMESTAMP(3);
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('canvas-yjs:' || p_canvas_id, 0));

  INSERT INTO "CanvasYjsUpdate" ("canvasId", "clientId", "batchId", "update")
  VALUES (p_canvas_id, p_client_id, p_batch_id, p_update)
  ON CONFLICT ("canvasId", "batchId") DO NOTHING
  RETURNING "id" INTO v_id;

  IF v_id IS NULL THEN
    RETURN QUERY SELECT false;
    RETURN;
  END IF;

  IF p_seed THEN
    UPDATE "Canvas"
    SET "seededAt" = (statement_timestamp() AT TIME ZONE 'UTC')
    WHERE "id" = p_canvas_id AND "deletedAt" IS NULL AND "seededAt" IS NULL;

    GET DIAGNOSTICS v_seeded = ROW_COUNT;
    IF v_seeded = 0 THEN
      IF EXISTS (SELECT 1 FROM "Canvas" WHERE "id" = p_canvas_id AND "deletedAt" IS NULL) THEN
        RAISE EXCEPTION 'already_seeded' USING ERRCODE = 'P0001';
      ELSE
        RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  UPDATE "Canvas"
  SET "yjsUnfoldedBytes" = "yjsUnfoldedBytes" + octet_length(p_update)
  WHERE "id" = p_canvas_id
    AND "deletedAt" IS NULL
    AND COALESCE(octet_length("yjsState"), 0) + "yjsUnfoldedBytes" + octet_length(p_update) <= p_max_bytes
  RETURNING "yjsWatermark", "yjsUnfoldedBytes", "yjsPruneAfter"
  INTO v_watermark, v_unfolded, v_prune_after;

  GET DIAGNOSTICS v_reserved = ROW_COUNT;
  IF v_reserved = 0 THEN
    IF EXISTS (SELECT 1 FROM "Canvas" WHERE "id" = p_canvas_id AND "deletedAt" IS NULL) THEN
      RAISE EXCEPTION 'CANVAS_YJS_SIZE_LIMIT' USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN QUERY SELECT
    (v_unfolded >= p_compaction_bytes)
    OR ((v_id - v_watermark) >= p_compaction_rows)
    OR COALESCE(v_prune_after <= (clock_timestamp() AT TIME ZONE 'UTC'), false);
END;
$$;
