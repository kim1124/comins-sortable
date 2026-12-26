import { createSortable } from '../../src/index.js';
import type { AfterDragResult, DragContext, SortableChange } from '../../src/core.js';

/**
 * Regression fixtures selected with `?case=board` and `?case=hidden`.
 * `?case=list` is a plain list for observing clicks.
 */
const record: {
  changes: { operation: string; orders: SortableChange['orders'] }[];
  starts: string[];
  after: string[];
  /** Set by a test to run application code inside a drag callback. */
  onDragStart?: () => void;
  onDrag?: () => void;
  onChange?: () => void;
} = { changes: [], starts: [], after: [] };
const callbacks = {
  onDragStart: (context: { source: { areaId: string }; itemId: string | number }) => {
    record.starts.push(`${context.source.areaId}/${context.itemId}`);
    record.onDragStart?.();
  },
  onDrag: () => { record.onDrag?.(); },
  onChange: (change: SortableChange) => {
    record.changes.push({ operation: change.operation, orders: change.orders });
    record.onChange?.();
  },
  onAfterDrag: (result: AfterDragResult) => { record.after.push(`${result.status}/${result.reason}`); },
};

function element(tag: string, attributes: Record<string, string>, text = ''): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.textContent = text;
  return created;
}

/**
 * Columns sort in one group while the cards inside them sort in another.
 * With `reject-columns` a card list takes every group but its accept refuses columns.
 */
function mountBoard(app: Element, query: URLSearchParams): void {
  const board = element('div', { 'data-test-board': '', style: 'display:flex;align-items:flex-start;gap:16px' });
  const lists = Object.entries({ todo: ['a', 'b', 'c'], done: ['x', 'y', 'z'] }).map(([columnId, cardIds]) => {
    const column = element('section', { 'data-column': '', 'data-sortable-id': columnId, style: 'width:200px' });
    const list = element('div', { 'data-test-list': columnId });
    for (const id of cardIds) list.append(element('div', { 'data-card': '', 'data-sortable-id': id }, id));
    column.append(element('h2', { 'data-column-header': '' }, columnId), list);
    board.append(column);
    return { columnId, list };
  });
  app.append(board);
  const sortable = createSortable(board, {
    areaId: 'board', group: 'columns', item: ':scope > [data-column]', direction: 'horizontal', ...callbacks,
  });
  for (const { columnId, list } of lists) {
    sortable.registerArea(list, {
      areaId: columnId, item: ':scope > [data-card]', parent: { areaId: 'board', itemId: columnId },
      ...(query.has('reject-columns')
        ? { group: { name: 'cards', put: true }, accept: (context) => context.source.areaId !== 'board' }
        : { group: 'cards' }),
    });
  }
}

/**
 * `hidden` is a comma-separated list of items that are filtered out with display: none.
 * `ids` lists the items, one letter each.
 * `above` puts a second list 16px above the first one, and `refuse-first` refuses the first place.
 * `multi` lets several items be selected and moved together, and `first` styles the first item.
 * `threshold` sets `swapThreshold`, `copy` copies items out of the list, and `list` styles it.
 * `tag` and `css` set the element and the class style of the items; `placeholder` styles a
 * class of the placeholder.
 * `link` makes each item itself a link that contains the drag handle.
 */
function mountList(app: Element, query: URLSearchParams): void {
  const hidden = new Set((query.get('hidden') ?? '').split(','));
  const horizontal = query.has('row');
  const list = element('div', { style: horizontal ? 'display:flex;gap:12px' : query.has('css') ? 'display:block' : '' });
  for (const id of query.get('ids') ?? 'abcde') {
    const card = query.has('link')
      ? element('a', { 'data-sortable-id': id, href: `#opened-${id}`, style: 'display:block' })
      : element(query.get('tag') ?? 'div', { 'data-sortable-id': id, class: 'patch-item' }, id);
    if (query.has('link')) card.append(element('span', { 'data-test-handle': '' }, `:: ${id}`));
    if (horizontal) card.style.width = '80px';
    if (hidden.has(id)) card.style.display = 'none';
    list.append(card);
  }
  list.style.cssText += query.get('list') ?? '';
  if (query.has('first')) (list.firstElementChild as HTMLElement).style.cssText += query.get('first');
  const above = element('div', { class: 'patch-above', style: 'margin-bottom:16px' });
  if (query.has('above')) {
    for (const id of ['x', 'y']) above.append(element('div', { 'data-sortable-id': id }, id));
    app.append(above);
  }
  app.append(list);
  if (query.has('css')) {
    app.append(element('style', {}, `.patch-item { ${query.get('css')} }
      .patch-placeholder { ${query.get('placeholder') ?? ''} } .patch-above .patch-placeholder { ${query.get('above') ?? ''} }`));
  }
  const dragOverlay = {
    render: ({ container }: { container: HTMLElement }) => { container.textContent = 'overlay'; return { destroy() {} }; },
  };
  const sortable = createSortable(list, {
    areaId: 'list', item: ':scope > [data-sortable-id]', animation: Number(query.get('animation') ?? 0),
    ...(query.has('css') ? { ignore: 'button', placeholder: { className: 'patch-placeholder' } } : {}),
    ...(query.has('refuse-first') ? { accept: (context: DragContext) => context.destination?.index !== 0 } : {}),
    ...(query.has('threshold') ? { swapThreshold: Number(query.get('threshold')) } : {}),
    ...(query.has('multi') ? { multiDrag: true } : {}),
    ...(query.has('copy') ? { group: { name: 'items', pull: 'copy' as const } } : {}),
    ...(query.has('overlay') ? { dragOverlay } : {}),
    ...(query.has('link') ? { handle: '[data-test-handle]' } : {}), ...callbacks,
  });
  if (query.has('above')) sortable.registerArea(above, {
    areaId: 'above', item: ':scope > [data-sortable-id]',
  });
}

export function mountPatchFixture(app: Element, query: URLSearchParams): void {
  if (query.get('case') === 'board') mountBoard(app, query);
  else mountList(app, query);
  window.__patchFixture = record;
}

declare global {
  interface Window { __patchFixture?: typeof record }
}
