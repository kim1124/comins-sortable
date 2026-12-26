import assert from 'node:assert/strict';
import test from 'node:test';

import { createDomTransaction } from '../../../src/vanilla/dom-transaction.js';
import type { DomTransactionArea } from '../../../src/vanilla/dom-transaction.js';
import { domFixture, fakeElement, hasCode } from '../helpers/core-fixtures.js';

const copyContext = {
  itemId: 'b',
  source: { areaId: 'todo', index: 1 },
  destination: { areaId: 'done', index: 1 },
  pointer: {
    type: 'mouse' as const,
    clientX: 10,
    clientY: 10,
    deltaX: 10,
    deltaY: 10,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  },
};

test('DOM transfers preserve header and footer after emptying and refilling a list', () => {
  const fixture = domFixture({ todo: ['a'], done: ['c'] });
  const todo = fixture.areas.todo!;
  const header = fakeElement('LI', { ownerDocument: todo.ownerDocument });
  const footer = fakeElement('LI', { ownerDocument: todo.ownerDocument });
  const item = todo.children[0]!;
  todo.insertBefore(header, item);
  todo.appendChild(footer);
  const registry = new Map<string, DomTransactionArea>([...fixture.registry].map(([areaId, element]) => [
    areaId, { element, item: '[data-sortable-id]' },
  ]));
  const transaction = createDomTransaction(registry);
  transaction.apply({
    operation: 'transfer', itemId: 'a', source: { areaId: 'todo', index: 0 }, destination: { areaId: 'done', index: 0 },
    orders: [{ areaId: 'todo', itemIds: [] }, { areaId: 'done', itemIds: ['a', 'c'] }],
  });
  transaction.release();
  assert.deepEqual(Array.from(todo.children), [header, footer]);
  transaction.apply({
    operation: 'transfer', itemId: 'a', source: { areaId: 'done', index: 0 }, destination: { areaId: 'todo', index: 0 },
    orders: [{ areaId: 'done', itemIds: ['c'] }, { areaId: 'todo', itemIds: ['a'] }],
  });
  assert.deepEqual(Array.from(todo.children), [header, item, footer]);
  transaction.rollback();
  assert.deepEqual(Array.from(todo.children), [header, footer]);
});

function transferChange(
  itemId: string,
  sourceAreaId: string,
  sourceIndex: number,
  destinationAreaId: string,
  destinationIndex: number,
) {
  return {
    operation: 'transfer' as const,
    itemId,
    source: { areaId: sourceAreaId, index: sourceIndex },
    destination: { areaId: destinationAreaId, index: destinationIndex },
    orders: [
      { areaId: sourceAreaId, itemIds: ['a'] },
      { areaId: destinationAreaId, itemIds: ['c', itemId] },
    ],
  };
}

test('DOM transaction commits source at placeholder position', () => {
  const fixture = domFixture({
    todo: ['a', 'b'],
    done: ['c'],
  });
  const transaction = createDomTransaction(fixture.registry);

  transaction.apply(transferChange('b', 'todo', 1, 'done', 1));

  assert.deepEqual(fixture.ids('todo'), ['a']);
  assert.deepEqual(fixture.ids('done'), ['c', 'b']);
});

test('DOM transaction restores original parent and sibling', () => {
  const fixture = domFixture({ todo: ['a', 'b'], done: ['c'] });
  const transaction = createDomTransaction(fixture.registry);

  transaction.apply(transferChange('b', 'todo', 1, 'done', 1));
  transaction.rollback();

  assert.deepEqual(fixture.ids('todo'), ['a', 'b']);
  assert.deepEqual(fixture.ids('done'), ['c']);
});

test('DOM transaction applies multi-item orders and swaps from emitted orders', () => {
  const fixture = domFixture({ todo: ['a', 'b', 'c', 'd'], done: ['x'] });
  const transaction = createDomTransaction(fixture.registry);

  transaction.apply({
    operation: 'transfer',
    itemId: 'b',
    itemIds: ['b', 'd'],
    source: { areaId: 'todo', index: 1 },
    destination: { areaId: 'done', index: 1 },
    orders: [
      { areaId: 'todo', itemIds: ['a', 'c'] },
      { areaId: 'done', itemIds: ['x', 'b', 'd'] },
    ],
  });
  assert.deepEqual(fixture.ids('todo'), ['a', 'c']);
  assert.deepEqual(fixture.ids('done'), ['x', 'b', 'd']);

  transaction.rollback();
  assert.deepEqual(fixture.ids('todo'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(fixture.ids('done'), ['x']);

  transaction.apply({
    operation: 'swap',
    itemId: 'a',
    swapItemId: 'd',
    source: { areaId: 'todo', index: 0 },
    destination: { areaId: 'todo', index: 3 },
    orders: [{ areaId: 'todo', itemIds: ['d', 'b', 'c', 'a'] }],
  });
  assert.deepEqual(fixture.ids('todo'), ['d', 'b', 'c', 'a']);
});

test('DOM copy transaction inserts a distinct prepared element and preserves its source', () => {
  const fixture = domFixture({ todo: ['a', 'b'], done: ['c'] });
  const registry = new Map<string, Element | DomTransactionArea>(fixture.registry);
  const sourceArea = fixture.areas.todo as Element;
  registry.set('todo', {
    element: sourceArea,
    item: '[data-sortable-id]',
    getItemId: (element: Element) => element.getAttribute('data-sortable-id') as string,
    copyElement: () => fakeElement('LI', {
      ownerDocument: sourceArea.ownerDocument,
      attributes: { 'data-sortable-id': 'b-copy' },
    }),
  });
  const transaction = createDomTransaction(registry);
  const source = fixture.areas.todo?.fixtureChildren[1];

  assert.equal(transaction.prepareCopy('todo', copyContext), 'b-copy');
  transaction.apply({
    operation: 'copy',
    sourceItemId: 'b',
    itemId: 'b-copy',
    source: copyContext.source,
    destination: copyContext.destination,
    orders: [
      { areaId: 'todo', itemIds: ['a', 'b'] },
      { areaId: 'done', itemIds: ['c', 'b-copy'] },
    ],
  });

  assert.deepEqual(fixture.ids('todo'), ['a', 'b']);
  assert.deepEqual(fixture.ids('done'), ['c', 'b-copy']);
  assert.notEqual(fixture.areas.done?.fixtureChildren[1], source);
  transaction.rollback();
  assert.deepEqual(fixture.ids('done'), ['c']);
});

test('DOM copy preparation rejects attached, mismatched, missing, and duplicate elements', () => {
  const fixture = domFixture({ todo: ['a', 'b'], done: ['c'] });
  const sourceArea = fixture.areas.todo as Element;
  const cases: Array<() => Element> = [
    () => fixture.areas.todo?.fixtureChildren[1] as Element,
    () => fakeElement('DIV', { ownerDocument: sourceArea.ownerDocument }),
    () => fakeElement('LI', {
      ownerDocument: sourceArea.ownerDocument,
      selectors: ['[data-sortable-id]'],
    }),
    () => fakeElement('LI', {
      ownerDocument: sourceArea.ownerDocument,
      attributes: { 'data-sortable-id': 'c' },
    }),
  ];

  for (const copyElement of cases) {
    const registry = new Map<string, Element | DomTransactionArea>(fixture.registry);
    registry.set('todo', {
      element: sourceArea,
      item: '[data-sortable-id]',
      getItemId: (element: Element) => element.getAttribute('data-sortable-id') as string,
      copyElement,
    });
    const transaction = createDomTransaction(registry);
    assert.throws(
      () => transaction.prepareCopy('todo', copyContext),
      (error) => hasCode('INVALID_ELEMENT')(error)
        || hasCode('MISSING_ITEM_ID')(error)
        || hasCode('DUPLICATE_ITEM_ID')(error),
    );
    assert.deepEqual(fixture.ids('todo'), ['a', 'b']);
    assert.deepEqual(fixture.ids('done'), ['c']);
  }
});

test('DOM copy rolls back immediately when the copy does not match its destination selector', () => {
  const fixture = domFixture({ todo: ['a', 'b'], done: ['c'] });
  const sourceArea = fixture.areas.todo as Element;
  const destinationArea = fixture.areas.done as Element;
  destinationArea.children[0]?.classList.add('destination-item');
  const copy = fakeElement('LI', {
    ownerDocument: sourceArea.ownerDocument,
    attributes: { 'data-sortable-id': 'b-copy' },
  });
  const registry = new Map<string, Element | DomTransactionArea>([
    ['todo', { element: sourceArea, item: '[data-sortable-id]', copyElement: () => copy }],
    ['done', { element: destinationArea, item: '.destination-item' }],
  ]);
  const transaction = createDomTransaction(registry);
  assert.equal(transaction.prepareCopy('todo', copyContext), 'b-copy');
  assert.throws(() => transaction.apply({
    operation: 'copy', sourceItemId: 'b', itemId: 'b-copy',
    source: copyContext.source, destination: copyContext.destination,
    orders: [{ areaId: 'todo', itemIds: ['a', 'b'] }, { areaId: 'done', itemIds: ['c', 'b-copy'] }],
  }), hasCode('INVALID_ELEMENT'));
  assert.deepEqual(fixture.ids('todo'), ['a', 'b']);
  assert.deepEqual(fixture.ids('done'), ['c']);
  assert.equal(copy.parentElement, null);
  transaction.rollback();
  assert.deepEqual(fixture.ids('done'), ['c']);
});

for (const removedId of ['a', 'b', 'c']) {
  test(`rollback does not resurrect owner-removed ${removedId}`, () => {
    const fixture = domFixture({ todo: ['a', 'b'], done: ['c'] });
    const transaction = createDomTransaction(fixture.registry);
    transaction.apply(transferChange('b', 'todo', 1, 'done', 1));
    for (const area of Object.values(fixture.areas)) {
      for (const item of Array.from(area.children)) {
        if (item.getAttribute('data-sortable-id') === removedId) item.remove();
      }
    }
    transaction.rollback();
    assert.deepEqual(fixture.ids('todo'), ['a', 'b'].filter((id) => id !== removedId));
    assert.deepEqual(fixture.ids('done'), ['c'].filter((id) => id !== removedId));
  });
}

test('rollback preserves an owner addition and an item moved outside affected areas', () => {
  const fixture = domFixture({ todo: ['a', 'b'], done: ['c'] });
  const transaction = createDomTransaction(fixture.registry);
  transaction.apply(transferChange('b', 'todo', 1, 'done', 1));
  const outside = fakeElement('UL');
  const moved = Array.from(fixture.areas.done!.children).find((item) => item.getAttribute('data-sortable-id') === 'c')!;
  outside.appendChild(moved);
  const added = fakeElement('LI', { attributes: { 'data-sortable-id': 'owner-added' } });
  fixture.areas.todo!.appendChild(added);
  transaction.rollback();
  assert.deepEqual(fixture.ids('todo'), ['owner-added', 'a', 'b']);
  assert.deepEqual(fixture.ids('done'), []);
  assert.equal(moved.parentElement, outside);
});

/** Record which nodes are attached again, since reattaching resets inner scroll, frames and media. */
function trackInsertions(parent: ReturnType<typeof fakeElement>): string[] {
  const inserted: string[] = [];
  const insertBefore = parent.insertBefore.bind(parent);
  parent.insertBefore = ((child: Element, reference: Node | null) => {
    inserted.push(child.getAttribute('data-sortable-id') ?? child.tagName);
    return insertBefore(child, reference);
  }) as typeof parent.insertBefore;
  return inserted;
}

test('a reorder and its rollback attach only the moved item', () => {
  const fixture = domFixture({ todo: ['a', 'b', 'c', 'd'] });
  const inserted = trackInsertions(fixture.areas.todo!);
  const transaction = createDomTransaction(fixture.registry);
  transaction.apply({
    operation: 'reorder', itemId: 'a', source: { areaId: 'todo', index: 0 }, destination: { areaId: 'todo', index: 2 },
    orders: [{ areaId: 'todo', itemIds: ['b', 'c', 'a', 'd'] }],
  });
  assert.deepEqual(fixture.ids('todo'), ['b', 'c', 'a', 'd']);
  assert.deepEqual(inserted, ['a']);
  transaction.rollback();
  assert.deepEqual(fixture.ids('todo'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(inserted, ['a', 'a']);
});

test('a transfer out of the front of a list leaves the other items attached', () => {
  const fixture = domFixture({ todo: ['b', 'a'], done: ['c'] });
  const todo = trackInsertions(fixture.areas.todo!);
  const done = trackInsertions(fixture.areas.done!);
  createDomTransaction(fixture.registry).apply(transferChange('b', 'todo', 0, 'done', 1));
  assert.deepEqual(fixture.ids('done'), ['c', 'b']);
  assert.deepEqual([todo, done], [[], ['b']]);
});

test('a divider between items keeps its place through a reorder and its rollback', () => {
  const fixture = domFixture({ todo: ['a', 'b', 'c', 'd'] });
  const todo = fixture.areas.todo!;
  const divider = fakeElement('HR', { ownerDocument: todo.ownerDocument });
  todo.insertBefore(divider, todo.children[2]!);
  const order = () => Array.from(todo.children).map((child) => child.getAttribute('data-sortable-id') ?? child.tagName);
  const transaction = createDomTransaction(new Map([['todo', { element: todo, item: '[data-sortable-id]' }]]));
  transaction.apply({
    operation: 'reorder', itemId: 'b', source: { areaId: 'todo', index: 1 }, destination: { areaId: 'todo', index: 0 },
    orders: [{ areaId: 'todo', itemIds: ['b', 'a', 'c', 'd'] }],
  });
  assert.deepEqual(order(), ['b', 'a', 'HR', 'c', 'd']);
  transaction.rollback();
  assert.deepEqual(order(), ['a', 'b', 'HR', 'c', 'd']);
});
