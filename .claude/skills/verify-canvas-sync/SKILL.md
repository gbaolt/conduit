---
name: verify-canvas-sync
description: Formal check that live canvas edits are never lost and never shown before the edits they build on. Use before and after a change to how canvas edits are saved, streamed, folded, pruned, or caught up, in neon-yjs-provider.ts, yjs-outbox.ts, canvas-remote-edits.ts, canvasYjsOpeningQuery, services/messages/live.ts, append_canvas_yjs, compactCanvasYjs, or the canvasYjs live stream. Also use when a canvas loses text, shows different text to two people, or misses edits after a reconnect.
---

Read `.agents/skills/verify-canvas-sync/SKILL.md` from the repository root and follow it.
