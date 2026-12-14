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
