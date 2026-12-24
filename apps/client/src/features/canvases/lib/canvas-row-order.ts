import { ContentType, type Doc, getItem, type ID, Item, XmlText } from 'yjs';

/**
 * Compares two letters by where their rows are in the document, and letters of one row by who wrote them. Yjs never
 * moves an item, so the answer is the same for everyone and stays the same.
 */
export function createRowOrder(doc: Doc) {
  let places = new Map<unknown, number>();

  const number = (row: XmlText) => {
    places.set(row, places.size);
    for (let item = row._start; item; item = item.right) {
      const { content } = item;
      if (content instanceof ContentType && content.type instanceof XmlText) {
        number(content.type);
      }
    }
  };

  const placeOf = (id: ID) => {
    const item = getItem(doc.store, id);
    // Yjs has discarded the row of this letter.
    if (!(item instanceof Item)) return -1;
    if (!places.has(item.parent)) {
      places = new Map();
      number(doc.get('root', XmlText));
    }
    return places.get(item.parent) ?? -1;
  };

  return (a: ID, b: ID) => {
    if (a.client === b.client && a.clock === b.clock) return 0;
    return placeOf(a) - placeOf(b) || a.client - b.client || a.clock - b.clock;
  };
}
