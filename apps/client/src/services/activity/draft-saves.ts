import type { Draft } from '@conduit/contract';
import { z } from 'zod';

import { client } from '@/lib/orpc';

import { sendKeepalive } from './send-keepalive';

/**
 * The last draft save this tab sent for a conversation, kept in `sessionStorage`. A read of the draft can
 * finish before that save lands, as on a reload, so the composer weighs the copy against what the read
 * returned. `confirmed` is set once the server acknowledges this save.
 */
const DraftCopySchema = z.object({
  body: z.string(),
  revision: z.number(),
  confirmed: z.boolean(),
});
type DraftCopy = z.infer<typeof DraftCopySchema>;

/** How long a copy the server never confirmed can win over another device's later draft. */
const UNCONFIRMED_COPY_TTL_MS = 30_000;

const COPY_PREFIX = 'conduit.unsent-draft:';
const copyKey = (roomId: string, parentId = '') =>
  `${COPY_PREFIX}${roomId}:${parentId}`;

/** `sessionStorage`, or undefined on the server and in a tab that blocks it. */
function tabStorage() {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function readCopy(key: string) {
  const raw = tabStorage()?.getItem(key);
  return raw ? DraftCopySchema.safeParse(safeJson(raw)).data : undefined;
}

function writeCopy(key: string, copy: DraftCopy) {
  try {
    tabStorage()?.setItem(key, JSON.stringify(copy));
  } catch {
    // A full storage only costs the copy; the save still goes.
  }
}

/** Drops every copy in this tab, so the next person to sign in here never sees one. */
export function clearDraftCopies() {
  const storage = tabStorage();
  if (!storage) return;
  for (const key of Object.keys(storage)) {
    if (key.startsWith(COPY_PREFIX)) storage.removeItem(key);
  }
}

const DEVICE_ID_KEY = 'conduit.device-id';
const REVISION_KEY = 'conduit.draft-revision';
let deviceId: string | undefined;
let lastRevision = 0;

/** `localStorage`, or undefined on the server and in a browser that blocks it. */
function deviceStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** This browser's id, shared by its tabs, so the server orders their draft saves by one clock. */
export function draftDeviceId() {
  if (deviceId) return deviceId;
  try {
    deviceId = localStorage.getItem(DEVICE_ID_KEY) ?? undefined;
    if (!deviceId) {
      deviceId = crypto.randomUUID();
      localStorage.setItem(DEVICE_ID_KEY, deviceId);
    }
  } catch {
    deviceId ??= crypto.randomUUID();
  }
  return deviceId;
}

/**
 * The revision of an edit made now: the clock in ms, raised past the last revision any tab of this browser
 * gave, even before a reload, so a clock that steps back cannot make later edits look older.
 */
export function nextRevision() {
  const stored = Number(deviceStorage()?.getItem(REVISION_KEY)) || 0;
  lastRevision = Math.max(Date.now(), lastRevision + 1, stored + 1);
  try {
    deviceStorage()?.setItem(REVISION_KEY, String(lastRevision));
  } catch {
    // Without storage the revision still rises within this page.
  }
  return lastRevision;
}

/**
 * Keeps an edit in the tab's copy before its save goes out, so a composer that mounts in the meantime, as one
 * does when a layout switches, starts from it.
 */
export function keepDraftCopy(
  roomId: string,
  parentId: string | undefined,
  body: string,
  revision: number
) {
  writeCopy(copyKey(roomId, parentId), { body, revision, confirmed: false });
}

/** Sends a draft save stamped with this device and the edit's revision, and keeps the tab's copy of it. */
export function saveDraft(
  roomId: string,
  parentId: string | undefined,
  body: string,
  revision: number
) {
  const key = copyKey(roomId, parentId);
  writeCopy(key, { body, revision, confirmed: false });
  const save = { roomId, parentId, body, deviceId: draftDeviceId(), revision };
  sendKeepalive((keepalive) =>
    client.drafts.save(save, { context: { keepalive } }).then(() => {
      if (readCopy(key)?.revision === revision) {
        writeCopy(key, { body, revision, confirmed: true });
      }
    })
  );
}

/**
 * What a composer starts from: the draft the read returned, or this tab's copy when the read missed it.
 * `resend` is set when the server may never have received the copy.
 *
 * - A server draft from this device at the copy's revision or later is current.
 * - From this device but older, the read raced the save: the copy is current, and is resent unless confirmed.
 * - A read that finished before the copy's edit, as a cached read is when a composer remounts, cannot have seen
 *   that edit: the copy is current, whichever device wrote the draft the read returned.
 * - From another device, a confirmed copy is older than it. An unconfirmed copy may still be on its way, so it
 *   wins only for a short while, after which the other device's draft does.
 */
export function startingDraft(
  server: Draft,
  copy: DraftCopy,
  device: string,
  now: number,
  readAt?: number
): { body: string; resend: DraftCopy | undefined } {
  if (server.deviceId === device) {
    return server.revision >= copy.revision
      ? { body: server.body, resend: undefined }
      : { body: copy.body, resend: copy.confirmed ? undefined : copy };
  }
  // A clock that stepped back makes the age negative, which says nothing about how fresh the copy is.
  const age = now - copy.revision;
  if (readAt !== undefined && age >= 0 && readAt < copy.revision) {
    return { body: copy.body, resend: copy.confirmed ? undefined : copy };
  }
  if (copy.confirmed || age < 0 || age >= UNCONFIRMED_COPY_TTL_MS) {
    return { body: server.body, resend: undefined };
  }
  return { body: copy.body, resend: copy };
}

/** `startingDraft` for a conversation, read from this tab's copy. */
export function startingDraftFor(
  roomId: string,
  parentId: string | undefined,
  server: Draft,
  readAt?: number
) {
  const copy = readCopy(copyKey(roomId, parentId));
  return copy
    ? startingDraft(server, copy, draftDeviceId(), Date.now(), readAt)
    : { body: server.body, resend: undefined };
}
