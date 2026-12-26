import assert from 'node:assert/strict';
import test from 'node:test';

import { createSortableScopeInternal } from '../../../src/core/scope.js';
import type { AfterDragResult, SortableAreaOptions, SortableChange } from '../../../src/core/model.js';
import { fakeElement, fakePlatform, pointer } from '../helpers/core-fixtures.js';
import type { FakeElement } from '../helpers/core-fixtures.js';
import { scopeFixture } from '../helpers/scope-fixtures.js';

const box = (left: number, top: number, width: number, height: number) => ({
  left, top, width, height, right: left + width, bottom: top + height,
});

/** A board whose columns are sortable and whose cards are sortable in a separate group. */
function boardFixture(options: { board?: Partial<SortableAreaOptions>; cardsGroup?: string } = {}) {
  const platform = fakePlatform();
  const make = (attributes: Record<string, string>, rect: ReturnType<typeof box>) => (
    fakeElement('DIV', { ownerDocument: platform.document, attributes, rect })
  );
  const board = make({ 'data-area': 'board' }, box(0, 0, 200, 200));
  const cardLists: Record<string, FakeElement> = {};
  const columns: Record<string, FakeElement> = {};
  const cards: Record<string, FakeElement> = {};
  for (const [column, cardIds] of Object.entries({ todo: ['a', 'b'], done: ['x', 'y'] })) {
    const left = column === 'todo' ? 0 : 100;
    const columnElement = make({ 'data-column': '', 'data-sortable-id': column }, box(left, 0, 100, 200));
    const list = make({ 'data-area': column }, box(left, 40, 100, 160));
    cardIds.forEach((id, index) => {
      const card = make({ 'data-card': '', 'data-sortable-id': id }, box(left, 40 + index * 40, 100, 40));
      list.appendChild(card);
      cards[id] = card;
    });
    columnElement.appendChild(list);
    board.appendChild(columnElement);
    cardLists[column] = list;
    columns[column] = columnElement;
  }
  const results: AfterDragResult[] = [];
  const changes: SortableChange[] = [];
  const scope = createSortableScopeInternal({
    onChange: (change) => { changes.push(change); },
    onAfterDrag: (result) => { results.push(result); },
  }, platform);
  const getItemId = (element: Element) => element.getAttribute('data-sortable-id') as string;
  scope.registerArea(board, {
    areaId: 'board', group: 'columns', item: '[data-column]', getItemId, direction: 'horizontal', ...options.board,
  });
  for (const [column, list] of Object.entries(cardLists)) {
    scope.registerArea(list, {
      areaId: column, group: options.cardsGroup ?? 'cards', item: '[data-card]', getItemId,
      direction: 'vertical', parent: { areaId: 'board', itemId: column },
    });
  }
  const drag = (area: FakeElement, source: FakeElement, to: { clientX: number; clientY: number }, hits: FakeElement[]) => {
    const start = pointer({
      clientX: source.getBoundingClientRect().left + 10, clientY: source.getBoundingClientRect().top + 10, target: source,
    });
    platform.setHits([source, area]);
    area.dispatch('pointerdown', start);
    platform.dispatchDocument('pointermove', { ...start, clientX: start.clientX + 5 });
    platform.flushFrame();
    platform.setHits(hits);
    platform.dispatchDocument('pointermove', { ...start, ...to });
    platform.flushFrame();
    platform.dispatchDocument('pointerup', { ...start, ...to });
  };
  return { platform, scope, board, columns, cards, cardLists, drag, results, changes };
}

test('a card reorders and transfers inside a sortable board of another group', () => {
  const reorder = boardFixture();
  reorder.drag(reorder.cardLists.todo!, reorder.cards.a!, { clientX: 10, clientY: 115 },
    [reorder.cards.b!, reorder.cardLists.todo!, reorder.columns.todo!, reorder.board]);
  assert.deepEqual(reorder.changes[0]?.orders, [{ areaId: 'todo', itemIds: ['b', 'a'] }]);
  reorder.scope.destroy();

  const transfer = boardFixture();
  transfer.drag(transfer.cardLists.todo!, transfer.cards.a!, { clientX: 150, clientY: 75 },
    [transfer.cards.x!, transfer.cardLists.done!, transfer.columns.done!, transfer.board]);
  assert.deepEqual(transfer.changes[0]?.orders, [
    { areaId: 'todo', itemIds: ['b'] },
    { areaId: 'done', itemIds: ['x', 'a', 'y'] },
  ]);
  transfer.scope.destroy();
});

test('a column moves while the pointer is over the card list of another column', () => {
  const fixture = boardFixture();
  fixture.drag(fixture.board, fixture.columns.todo!, { clientX: 180, clientY: 100 },
    [fixture.cards.y!, fixture.cardLists.done!, fixture.columns.done!, fixture.board]);
  assert.deepEqual(fixture.changes[0]?.orders, [{ areaId: 'board', itemIds: ['done', 'todo'] }]);
  fixture.scope.destroy();
});

for (const [name, group, takes, accept, moved] of [
  ['whose group takes the card and accepts it', 'columns', undefined, true, true],
  ['whose group takes the card but refuses it', 'columns', undefined, false, false],
  ['whose put takes the card but whose accept refuses it', 'cards', true, false, false],
  ['whose put does not take the card', 'columns', false, false, true],
  ['of another group', 'cards', undefined, false, true],
] as const) {
  test(`a card in a nested list ${moved ? 'moves' : 'stays'} below an outer area ${name}`, () => {
    let asked = 0;
    const fixture = boardFixture({
      cardsGroup: group,
      board: {
        ...(takes === undefined ? {} : { group: { name: 'columns', put: takes } }),
        accept: () => { asked += 1; return accept; },
      },
    });
    fixture.drag(fixture.cardLists.todo!, fixture.cards.a!, { clientX: 10, clientY: 115 },
      [fixture.cards.b!, fixture.cardLists.todo!, fixture.columns.todo!, fixture.board]);
    if (moved) assert.deepEqual(fixture.changes[0]?.orders, [{ areaId: 'todo', itemIds: ['b', 'a'] }]);
    else assert.deepEqual([fixture.changes, fixture.results[0]?.reason], [[], 'not-accepted']);
    // The accept of an area whose group does not take the item is not asked.
    assert.equal(asked > 0, !moved || accept);
    fixture.scope.destroy();
  });
}

test('a disabled outer area still stops sorting in its nested areas', () => {
  const fixture = boardFixture({ board: { disabled: true } });
  fixture.drag(fixture.cardLists.todo!, fixture.cards.a!, { clientX: 10, clientY: 115 },
    [fixture.cards.b!, fixture.cardLists.todo!, fixture.columns.todo!, fixture.board]);
  assert.deepEqual(fixture.changes, []);
  assert.equal(fixture.results[0]?.reason, 'disabled');
  fixture.scope.destroy();
});

test('a nested area that rejects the item still rejects it instead of using the outer area', () => {
  const fixture = boardFixture({ cardsGroup: 'columns' });
  fixture.scope.updateArea('done', { accept: () => false });
  fixture.drag(fixture.cardLists.todo!, fixture.cards.a!, { clientX: 150, clientY: 75 },
    [fixture.cards.x!, fixture.cardLists.done!, fixture.columns.done!, fixture.board]);
  assert.deepEqual(fixture.changes, []);
  assert.equal(fixture.results[0]?.reason, 'not-accepted');
  fixture.scope.destroy();
});

for (const hidden of ['a', 'b', 'c']) {
  test(`an unrendered ${hidden} does not shift the insertion position`, () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const fixture = scopeFixture({ todoItemIds: ids, doneItemIds: ['x'] });
    const element = fixture.item('todo', ids.indexOf(hidden));
    Object.assign(element.rect, box(0, 0, 0, 0));
    const firstRendered = ids.find((id) => id !== hidden)!;
    fixture.begin('todo', 4);
    fixture.move('todo', ids.indexOf(firstRendered));
    fixture.release();
    fixture.platform.flushFrame();
    const order = fixture.ids('todo').filter((id) => id !== hidden);
    assert.deepEqual(order, ['e', ...ids.filter((id) => id !== hidden && id !== 'e')]);
    assert.equal(fixture.results[0]?.reason, 'drop');
    fixture.scope.destroy();
  });
}

test('releasing next to an unrendered item without moving past a rendered one keeps the order', () => {
  const changes: SortableChange[] = [];
  const fixture = scopeFixture({ todoItemIds: ['a', 'b', 'c'], doneItemIds: ['x'], onChange: (change) => { changes.push(change); } });
  Object.assign(fixture.item('todo', 1).rect, box(0, 0, 0, 0));
  fixture.begin('todo', 2);
  fixture.move('todo', 3);
  fixture.release();
  assert.deepEqual(changes, []);
  assert.deepEqual(fixture.ids('todo'), ['a', 'b', 'c']);
  fixture.scope.destroy();
});

test('entering another area below its swap threshold starts at the pointer, not at the front', () => {
  const fixture = scopeFixture({ swapThreshold: 0.2, doneItemIds: ['w', 'x', 'y', 'z'] });
  fixture.begin('todo', 0);
  fixture.move('done', 2);
  fixture.release();
  fixture.platform.flushFrame();
  assert.deepEqual(fixture.ids('done'), ['w', 'x', 'a', 'y', 'z']);
  fixture.scope.destroy();
});

for (const [name, ratio, invertSwap, expected] of [
  ['past the threshold', 0.42, false, ['w', 'x', 'y', 'a', 'z']],
  ['below the threshold', 0.35, false, ['w', 'x', 'a', 'y', 'z']],
  ['below the inverted threshold', 0.42, true, ['w', 'x', 'a', 'y', 'z']],
] as const) {
  test(`entering another area ${name} uses the threshold`, () => {
    const fixture = scopeFixture({ swapThreshold: 0.2, doneItemIds: ['w', 'x', 'y', 'z'] });
    fixture.scope.updateArea('done', { swapThreshold: 0.2, invertSwap });
    fixture.begin('todo', 0);
    const target = fixture.item('done', 2);
    const rect = target.getBoundingClientRect();
    const next = pointer({ clientX: rect.left + 10, clientY: rect.top + rect.height * ratio, target });
    fixture.platform.setHits([target, fixture.area('done')]);
    fixture.platform.dispatchDocument('pointermove', next);
    fixture.platform.flushFrame();
    fixture.platform.dispatchDocument('pointerup', next);
    fixture.platform.flushFrame();
    assert.deepEqual(fixture.ids('done'), [...expected]);
    fixture.scope.destroy();
  });
}

test('a dragged descendant that receives pointer events does not hold the item in its list', () => {
  const fixture = scopeFixture();
  const source = fixture.item('todo', 0);
  const child = fakeElement('SPAN', { ownerDocument: fixture.platform.document });
  source.appendChild(child);
  fixture.begin('todo', 0);
  const target = fixture.item('done', 1);
  const rect = target.getBoundingClientRect();
  const next = pointer({ clientX: rect.left + 10, clientY: rect.top + 1, target });
  fixture.platform.setHits([child, target, fixture.area('done')]);
  fixture.platform.dispatchDocument('pointermove', next);
  fixture.platform.flushFrame();
  fixture.platform.dispatchDocument('pointerup', next);
  fixture.platform.flushFrame();
  assert.deepEqual(fixture.ids('todo'), ['b']);
  assert.deepEqual(fixture.ids('done'), ['c', 'a', 'd']);
  fixture.scope.destroy();
});

const selected = (area: FakeElement) => area.fixtureChildren
  .filter((element) => element.hasAttribute('data-comins-sortable-selected'))
  .map((element) => element.getAttribute('data-sortable-id'));

for (const leave of ['transfer', 'removal'] as const) {
  test(`Shift selection restarts from the clicked item after the anchor leaves by ${leave}`, () => {
    const fixture = scopeFixture({ multiDrag: true, todoItemIds: ['a', 'b', 'c', 'd'], doneItemIds: ['x'] });
    if (leave === 'transfer') {
      fixture.drop('todo', 0, 'done', 0);
      fixture.platform.flushFrame();
    } else {
      fixture.select('todo', 0);
      fixture.item('todo', 0).remove();
    }
    fixture.select('todo', 1, { shiftKey: true });
    assert.deepEqual(selected(fixture.area('todo')), ['c']);
    fixture.select('todo', 2, { shiftKey: true });
    assert.deepEqual(selected(fixture.area('todo')), ['c', 'd']);
    fixture.scope.destroy();
  });
}

test('an item moved into an area without multiDrag is not left selected', () => {
  const fixture = scopeFixture({ multiDrag: true });
  fixture.scope.updateArea('done', { multiDrag: false });
  fixture.drop('todo', 0, 'done', 0);
  fixture.platform.flushFrame();
  assert.deepEqual(fixture.ids('done'), ['a', 'c', 'd']);
  assert.deepEqual(selected(fixture.area('done')), []);
  fixture.scope.destroy();
});

test('cleanup keeps styles that the application wrote during the drag', () => {
  const fixture = scopeFixture({
    onChange: () => { fixture.item('todo', 1).style.zIndex = '3'; fixture.item('todo', 1).style.height = '80px'; },
  });
  const source = fixture.item('todo', 0);
  source.style.zIndex = '1';
  source.style.width = '90px';
  fixture.drop('todo', 0, 'todo', 2);
  fixture.platform.flushFrame();
  assert.deepEqual(fixture.ids('todo'), ['b', 'a']);
  assert.equal(source.style.zIndex, '3');
  assert.equal(source.style.height, '80px');
  assert.equal(source.style.width, '90px');
  assert.equal(source.style.position, '');
  assert.equal(source.style.transform, '');
  fixture.scope.destroy();
});

for (const ending of ['drop', 'escape', 'cancel in the callback'] as const) {
  test(`styles that drag callbacks write are restored (${ending})`, () => {
    const styled = () => fixture.item('todo', 0).style;
    const fixture = scopeFixture({
      onDragStart: () => {
        styled().transform = 'rotate(2deg)';
        styled().zIndex = '50';
        if (ending === 'cancel in the callback') fixture.scope.cancel();
      },
      onDrag: () => { styled().transform += ' rotate(2deg)'; },
    });
    const source = fixture.item('todo', 0);
    source.style.zIndex = '1';
    fixture.begin('todo', 0);
    if (ending !== 'cancel in the callback') {
      fixture.move('todo', 1);
      if (ending === 'drop') fixture.release();
      else fixture.terminate('escape');
    }
    fixture.platform.flushFrame();
    assert.equal(source.style.transform, '');
    assert.equal(source.style.zIndex, '1');
    fixture.scope.destroy();
  });
}

test('a style written outside the callbacks survives although a callback writes as well', () => {
  const fixture = scopeFixture({ onDrag: () => { fixture.item('todo', 0).style.zIndex = '50'; } });
  const source = fixture.item('todo', 0);
  fixture.begin('todo', 0);
  source.style.height = '80px';
  source.style.zIndex = '3';
  fixture.move('todo', 1);
  fixture.move('todo', 2);
  fixture.terminate('escape');
  assert.equal(source.style.height, '80px');
  assert.equal(source.style.zIndex, '3');
  fixture.scope.destroy();
});

test('cleanup leaves focus where the application placed it', () => {
  const fixture = scopeFixture({ onChange: () => { dialog.focus(); } });
  const dialog = fakeElement('INPUT', { ownerDocument: fixture.platform.document });
  fixture.drop('todo', 0, 'todo', 2);
  fixture.platform.flushFrame();
  assert.equal(fixture.platform.document.activeElement, dialog);
  fixture.scope.destroy();
});

test('an option update still reports an item without an ID', () => {
  const fixture = scopeFixture();
  fixture.scope.updateArea('todo', { getItemId: (element) => element.getAttribute('data-sortable-id') as string });
  fixture.item('todo', 0).removeAttribute('data-sortable-id');
  assert.throws(() => fixture.scope.updateArea('todo', { disabled: true }), { code: 'MISSING_ITEM_ID' });
  fixture.scope.destroy();
});

test('a wider item selector that duplicates an ID of another area is refused', () => {
  const platform = fakePlatform();
  const scope = createSortableScopeInternal({}, platform);
  const mount = (areaId: string, items: readonly (readonly [string, string])[]) => {
    const element = fakeElement('DIV', { ownerDocument: platform.document });
    for (const [id, name] of items) {
      element.appendChild(fakeElement('DIV', { ownerDocument: platform.document, attributes: { 'data-sortable-id': id, [name]: '' } }));
    }
    scope.registerArea(element, {
      areaId, group: 'tasks', item: '[data-card]', getItemId: (child) => child.getAttribute('data-sortable-id') as string,
    });
  };
  mount('todo', [['a', 'data-card'], ['x', 'data-extra']]);
  mount('done', [['x', 'data-card']]);
  assert.throws(() => scope.updateArea('todo', { item: '[data-sortable-id]' }), { code: 'DUPLICATE_ITEM_ID' });
  // The refused selector is not kept, so checking the whole group again succeeds.
  scope.updateArea('done', { group: { name: 'tasks' }, getItemId: (child) => child.getAttribute('data-sortable-id') as string });
  scope.destroy();
});

test('an option update does not read sibling areas, but an identity change does', () => {
  let doneReads = 0;
  const fixture = scopeFixture();
  fixture.scope.updateArea('done', {
    getItemId: (element) => { doneReads += 1; return element.getAttribute('data-sortable-id') as string; },
  });
  doneReads = 0;
  fixture.scope.updateArea('todo', { accept: () => true, group: { name: 'tasks' } });
  assert.equal(doneReads, 0);
  fixture.scope.updateArea('todo', { group: 'other' });
  assert.ok(doneReads > 0);
  fixture.scope.destroy();
});

for (const [name, put, accept, reason, moved] of [
  ['takes the group but rejects the column', true, false, 'not-accepted', false],
  ['does not take the group', false, false, 'drop', true],
] as const) {
  test(`a column over a card list that ${name} ends with ${reason}`, () => {
    const fixture = boardFixture();
    fixture.scope.updateArea('done', { group: { name: 'cards', put }, accept: () => accept });
    fixture.drag(fixture.board, fixture.columns.todo!, { clientX: 180, clientY: 100 },
      [fixture.cards.y!, fixture.cardLists.done!, fixture.columns.done!, fixture.board]);
    assert.equal(fixture.changes.length, moved ? 1 : 0);
    if (!moved) assert.equal(fixture.results[0]?.reason, reason);
    fixture.scope.destroy();
  });
}

for (const contained of [false, true]) {
  test(`positions that the application wrote before another move survive (contained=${contained})`, () => {
    const fixture = scopeFixture();
    if (contained) fixture.area('todo').computedStyle.transform = 'matrix(1, 0, 0, 1, 0, 0)';
    const source = fixture.item('todo', 0);
    source.style.top = '5px';
    fixture.begin('todo', 0);
    source.style.left = '77px';
    source.style.top = '12px';
    fixture.move('todo', 1);
    fixture.move('todo', 2);
    fixture.release();
    fixture.platform.flushFrame();
    assert.equal(source.style.left, '77px');
    assert.equal(source.style.top, '12px');
    assert.equal(source.style.transform, '');
    assert.equal(source.style.position, '');
    fixture.scope.destroy();
  });
}

test('positions that the application did not write are restored', () => {
  const fixture = scopeFixture();
  const source = fixture.item('todo', 0);
  source.style.left = '3px';
  fixture.begin('todo', 0);
  fixture.move('todo', 1);
  fixture.move('todo', 2);
  fixture.terminate('escape');
  assert.equal(source.style.left, '3px');
  assert.equal(source.style.top, '');
  fixture.scope.destroy();
});

test('a disabled card list that takes the group stops a column without asking accept', () => {
  let asked = 0;
  const fixture = boardFixture();
  fixture.scope.updateArea('done', {
    disabled: true, group: { name: 'cards', put: true }, accept: () => { asked += 1; return true; },
  });
  fixture.drag(fixture.board, fixture.columns.todo!, { clientX: 180, clientY: 100 },
    [fixture.cards.y!, fixture.cardLists.done!, fixture.columns.done!, fixture.board]);
  assert.deepEqual(fixture.changes, []);
  assert.equal(fixture.results[0]?.reason, 'disabled');
  assert.equal(asked, 0);
  fixture.scope.destroy();
});
