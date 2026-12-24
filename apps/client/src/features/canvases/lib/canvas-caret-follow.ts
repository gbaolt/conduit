import type { Awareness } from 'y-protocols/awareness';
import {
  compareIDs,
  compareRelativePositions,
  type ContentType,
  createAbsolutePositionFromRelativePosition,
  createRelativePositionFromJSON,
  createRelativePositionFromTypeIndex,
  type Doc,
  getItem,
  getState,
  type ID,
  isDeleted,
  Item,
  type RelativePosition,
  type Transaction,
  XmlText,
} from 'yjs';

import type { MoveIndex } from './canvas-move-index';
import {
  type Beside,
  positionBeside,
  type Stranded,
} from './canvas-stranded-text';
import { idAt, isTextNode } from './canvas-text-rows';

/** Ties a position to what is on its left. */
const stickLeft = (position: RelativePosition, doc: Doc) => {
  const at = createAbsolutePositionFromRelativePosition(position, doc);
  return at && createRelativePositionFromTypeIndex(at.type, at.index, -1);
};

/**
 * Keeps this person's caret behind the letter they typed last. The binding ties a caret to the letter on its right,
 * so what someone else types at the same spot would end up in front of the caret, and in the middle of a word.
 */
function keepCaretBehindText(awareness: Awareness) {
  const setLocalState = awareness.setLocalState.bind(awareness);
  awareness.setLocalState = (next) => {
    const current = awareness.getLocalState();
    // The same object again only tells peers that this person is still here.
    if (!next?.anchorPos || !next.focusPos || next === current) {
      setLocalState(next);
      return;
    }
    // The ends of a selection stay where the binding puts them.
    if (!compareRelativePositions(next.anchorPos, next.focusPos)) {
      setLocalState(next);
      return;
    }
    const caret = stickLeft(
      createRelativePositionFromJSON(next.anchorPos),
      awareness.doc
    );
    if (!caret) {
      setLocalState(next);
      return;
    }
    const isSame =
      compareRelativePositions(caret, current?.anchorPos ?? null) &&
      compareRelativePositions(caret, current?.focusPos ?? null) &&
      next.focusing === current?.focusing;
    // The binding never sees its own position come back, so it sets the same caret on every edit.
    if (!isSame) setLocalState({ ...next, anchorPos: caret, focusPos: caret });
  };
}

/** The row a position is in, and the item and offset just right of it. No item means the end of the row. */
function placeOf({ item: id, type, assoc }: RelativePosition, doc: Doc) {
  const of = id ?? type;
  if (!of || of.clock >= getState(doc.store, of.client)) return null;
  const item = getItem(doc.store, of);
  if (!(item instanceof Item)) return null;
  if (id) {
    const offset = id.clock - item.id.clock + (assoc < 0 ? 1 : 0);
    return { row: item.parent, item, offset };
  }
  const row = (item.content as ContentType).type;
  if (!(row instanceof XmlText)) return null;
  if (assoc < 0) return { row, item: row._start, offset: 0 };
  let last = row._start;
  while (last?.right) last = last.right;
  return { row, item: last, offset: last?.length ?? 0 };
}

/**
 * Where a caret goes when the text on its left moved, or the text on its right if it has none, or null to leave it.
 * `held` is the letter that the caret goes with whatever is beside it now.
 */
function followText(
  json: unknown,
  { doc, deleteSet, beforeState }: Transaction,
  index: MoveIndex,
  stranded: Stranded[],
  held: Beside | null
) {
  const position = createRelativePositionFromJSON(json);
  const place = placeOf(position, doc);
  if (!place || !(place.row instanceof XmlText)) return null;

  const isNew = ({ client, clock }: ID) =>
    clock >= (beforeState.get(client) ?? 0);
  /** Whether this edit moved the letter. A row keeps traces of the letters that left it long ago. */
  const movedNow = (id: ID) => {
    const links = index.linksFrom(id);
    return links.length > 0 && (isDeleted(deleteSet, id) || links.some(isNew));
  };
  const isStranded = (id: ID) =>
    stranded.some(({ ids }) => ids.some((one) => compareIDs(one, id)));

  let typed: Beside | null = null;
  const findTarget = (): Beside | null => {
    if (held && movedNow(held.letter)) return held;
    let { item, offset } = place;
    while (item) {
      for (let i = offset - 1; i >= 0; i--) {
        const id = idAt(item.id, i);
        if (movedNow(id)) return { letter: id, side: 'after' };
        // This letter is about to go where its neighbors went, and the caret goes along.
        if (isStranded(id)) typed ??= { letter: id, side: 'after' };
        else if (!item.deleted && !isTextNode(item)) return null;
      }
      item = item.left;
      offset = item?.length ?? 0;
    }
    ({ item, offset } = place);
    while (item) {
      for (let i = offset; i < item.length; i++) {
        const id = idAt(item.id, i);
        if (movedNow(id)) return { letter: id, side: 'before' };
        if (!item.deleted && !isTextNode(item) && !isNew(id)) return null;
      }
      item = item.right;
      offset = 0;
    }
    return null;
  };

  const target = findTarget();
  const at = target && positionBeside(target, doc, index);
  if (!at) return null;
  const now = createAbsolutePositionFromRelativePosition(position, doc);
  if (now?.type === at.row && now.index === at.index) return null;
  return {
    position: createRelativePositionFromTypeIndex(at.row, at.index, -1),
    hold:
      typed ??
      (target?.side === 'before'
        ? { letter: index.settle(target.letter).latest, side: target.side }
        : held),
  };
}

/** Moves this person's caret along with the text it was in. */
export function createCaretFollower(awareness: Awareness, index: MoveIndex) {
  keepCaretBehindText(awareness);
  /**
   * The letter that the caret goes with, as long as it stays at `caret`. The row break in front of a letter can get
   * lost for a moment and come back, and a letter this person just typed can take a moment to follow its neighbors.
   */
  let held: { beside: Beside; caret: RelativePosition } | null = null;

  /** Returns whether the caret moved. Peers do not hear of it. */
  return (stranded: Stranded[], transaction: Transaction) => {
    const state = awareness.getLocalState();
    if (!state?.anchorPos || !state.focusPos) return false;
    const beside =
      held && compareRelativePositions(held.caret, state.focusPos)
        ? held.beside
        : null;
    const follow = (position: unknown) =>
      followText(position, transaction, index, stranded, beside);
    const anchor = follow(state.anchorPos);
    const focus = follow(state.focusPos);
    if (!anchor && !focus) return false;
    // The binding reads the caret from this object while it applies the edit.
    if (anchor) state.anchorPos = anchor.position;
    if (focus) state.focusPos = focus.position;
    held = focus?.hold ? { beside: focus.hold, caret: focus.position } : null;
    return true;
  };
}
