import { SortableError } from '../core/errors.js';
import { createBatchedItemIdReader } from '../core/item-id-reader.js';
import type { ItemKey, SortableId } from '../core/model.js';

export function resolveItemIds<T>(
  items: readonly T[],
  itemKey: ItemKey<T>,
): readonly SortableId[] {
  return items.map((item) => resolveItemId(item, itemKey));
}

export function resolveItemId<T>(item: T, itemKey: ItemKey<T>): SortableId {
  const value = typeof itemKey === 'function'
    ? itemKey(item)
    : item[itemKey];

  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new SortableError('MISSING_ITEM_ID');
  }

  return value;
}

export interface ItemKeyUse<T> {
  items: readonly T[];
  itemKey: ItemKey<T>;
}

/** Keeps the key together with the items it was last used for. Owners can mutate either in place. */
export function rememberItemKey<T>({ items, itemKey }: ItemKeyUse<T>): ItemKeyUse<T> {
  return { items: typeof itemKey === 'function' ? [...items] : items, itemKey };
}

/**
 * An inline key function is new on every update, so compare the IDs that it yields.
 * The previous function can close over its own list: ask it only about those items.
 */
export function itemKeyChanged<T>(previous: ItemKeyUse<T>, next: ItemKeyUse<T>): boolean {
  if (previous.itemKey === next.itemKey) return false;
  const known = typeof previous.itemKey === 'function' ? new Set(previous.items) : null;
  try {
    return next.items.some((item) => (
      (known === null || known.has(item))
      && resolveItemId(item, previous.itemKey) !== resolveItemId(item, next.itemKey)
    ));
  } catch {
    // Let the Core validation report an ID that cannot be read.
    return true;
  }
}

export function createPositionalItemIdReader<T>(
  getArea: () => HTMLElement | null,
  getElements: (area: HTMLElement) => readonly Element[],
  getModel: () => { items: readonly T[]; itemKey: ItemKey<T> },
): (element: Element) => SortableId {
  return createBatchedItemIdReader(() => {
    const area = getArea();
    if (area === null) throw new SortableError('INVALID_ELEMENT');
    const { items, itemKey } = getModel();
    const elements = getElements(area);
    if (elements.length !== items.length) throw new SortableError('INVALID_ELEMENT');
    const indices = new Map<Element, number>();
    elements.forEach((element, index) => indices.set(element, index));

    return (element) => {
      const index = indices.get(element);
      const item = index === undefined ? undefined : items[index];
      if (item === undefined || element.parentElement !== area) throw new SortableError('INVALID_ELEMENT');
      return resolveItemId(item, itemKey);
    };
  });
}
