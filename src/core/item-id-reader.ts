import type { SortableId } from './model.js';

type ItemIdReader = (element: Element) => SortableId;

const prepareBatch = new WeakMap<ItemIdReader, () => ItemIdReader>();

export function createBatchedItemIdReader(prepare: () => ItemIdReader): ItemIdReader {
  const read = (element: Element): SortableId => prepare()(element);
  prepareBatch.set(read, prepare);
  return read;
}

export function itemIdReaderForPass(source: { getItemId: ItemIdReader }): ItemIdReader {
  const prepare = prepareBatch.get(source.getItemId);
  if (prepare === undefined) return (element) => source.getItemId(element);

  // Read on the first lookup, then reuse the same snapshot for this pass only.
  let read: ItemIdReader | undefined;
  return (element) => (read ??= prepare())(element);
}
