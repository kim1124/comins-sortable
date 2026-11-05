import assert from 'node:assert/strict';
import test from 'node:test';

import {
  fakeElement,
  fakePlatform,
  hasCode,
  pointer,
  selectorDocument,
} from '../helpers/core-fixtures.js';

function options() {
  return {
    areaId: 'todo',
    item: '[data-sortable-id]',
  };
}

test('createSortable resolves selectors only at call time', async () => {
  const module = await import('../../../src/index.js');
  const originalDocument = globalThis.document;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: selectorDocument({}),
  });

  try {
    assert.equal(typeof module.createSortable, 'function');
    assert.throws(
      () => module.createSortable('[', options()),
      hasCode('INVALID_ELEMENT'),
    );
    assert.throws(
      () => module.createSortable('#missing', options()),
      hasCode('INVALID_ELEMENT'),
    );
    const platform = fakePlatform();
    const sortable = module.createSortable(
      area(platform.document, 0, ['a']),
      options(),
    );
    assert.throws(
      () => sortable.registerArea('[', { areaId: 'done', item: '[data-sortable-id]' }),
      hasCode('INVALID_ELEMENT'),
    );
    assert.throws(
      () => sortable.registerArea('#missing', { areaId: 'done', item: '[data-sortable-id]' }),
      hasCode('INVALID_ELEMENT'),
    );
    sortable.destroy();
  } finally {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: originalDocument,
    });
  }
});

test('createSortable commits DOM before the core next-frame verification', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const results: string[] = [];
  const sortable = createSortable(todo, {
    ...options(),
    onAfterDrag: (result) => results.push(result.reason),
  });
  sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]' });

  const source = todo.fixtureChildren[1] as Element;
  const start = pointer({
    clientX: 10,
    clientY: 40,
    target: source,
  });
  platform.setHits([source, todo]);
  todo.dispatch('pointerdown', start);
  platform.dispatchDocument('pointermove', pointer({
    ...start,
    clientX: 14,
    target: source,
  }));
  platform.flushFrame();
  const destination = done.fixtureChildren[0] as Element;
  platform.setHits([destination, done]);
  platform.dispatchDocument('pointermove', pointer({
    clientX: 210,
    clientY: 1,
    target: destination,
  }));
  platform.flushFrame();
  platform.dispatchDocument('pointerup', pointer({
    clientX: 210,
    clientY: 1,
    target: destination,
  }));
  platform.flushFrame();

  assert.deepEqual(ids(todo), ['a']);
  assert.deepEqual(ids(done), ['b', 'c']);
  assert.deepEqual(results, ['drop']);
});

test('createSortable copies a distinct element without removing the source', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const operations: string[] = [];
  const sortable = createSortable(todo, {
    ...options(),
    group: { name: 'tasks', pull: 'copy' },
    copyElement: (source, context) => {
      assert.equal(source.getAttribute('data-sortable-id'), 'b');
      assert.deepEqual(context.destination, { areaId: 'done', index: 0 });
      return fakeElement('LI', {
        ownerDocument: platform.document,
        attributes: { 'data-sortable-id': 'b-copy' },
      });
    },
    onChange: (change) => operations.push(change.operation),
  });
  sortable.registerArea(done, {
    areaId: 'done',
    group: 'tasks',
    item: '[data-sortable-id]',
  });

  transfer(platform, todo, done);

  assert.deepEqual(ids(todo), ['a', 'b']);
  assert.deepEqual(ids(done), ['b-copy', 'c']);
  assert.deepEqual(operations, ['copy']);
});

test('cancellation from copyElement leaves the next copy usable', async (t) => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const errors: unknown[] = [];
  const reasons: string[] = [];
  const changes: string[] = [];
  let factoryCalls = 0;
  const sortable = createSortable(todo, {
    ...options(),
    group: { name: 'tasks', pull: 'copy' },
    copyElement: () => {
      factoryCalls += 1;
      if (factoryCalls === 1) sortable.cancel();
      return fakeElement('LI', {
        ownerDocument: platform.document,
        attributes: { 'data-sortable-id': `b-copy-${factoryCalls}` },
      });
    },
    onChange: (change) => changes.push(change.operation),
    onAfterDrag: (result) => reasons.push(result.reason),
    onError: (error) => errors.push(error),
  });
  sortable.registerArea(done, { areaId: 'done', group: 'tasks', item: '[data-sortable-id]' });
  t.after(() => sortable.destroy());

  transfer(platform, todo, done);
  const first = { errors: errors.map((error) => (error as { code?: string }).code), done: ids(done) };
  transfer(platform, todo, done);

  assert.deepEqual({ first, factoryCalls, reasons, changes, errors, todo: ids(todo), done: ids(done) }, {
    first: { errors: [], done: ['c'] },
    factoryCalls: 2,
    reasons: ['escape', 'drop'],
    changes: ['copy'],
    errors: [],
    todo: ['a', 'b'],
    done: ['b-copy-2', 'c'],
  });
  assert.equal(platform.listenerCount(), 0);
  assert.equal(platform.frameCount(), 0);
});

test('createSortable restores the source before after-drag after a user onChange error', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const observed: string[] = [];
  const sortable = createSortable(todo, {
    ...options(),
    onChange: () => { throw new Error('consumer failure'); },
    onAfterDrag: () => observed.push([...ids(todo), ...ids(done)].join(',')),
    onError: () => {},
  });
  sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]' });

  const source = todo.fixtureChildren[1] as Element;
  const start = pointer({ clientX: 10, clientY: 40, target: source });
  platform.setHits([source, todo]);
  todo.dispatch('pointerdown', start);
  platform.dispatchDocument('pointermove', pointer({ ...start, clientX: 14, target: source }));
  platform.flushFrame();
  const destination = done.fixtureChildren[0] as Element;
  platform.setHits([destination, done]);
  platform.dispatchDocument('pointermove', pointer({
    clientX: 210,
    clientY: 1,
    target: destination,
  }));
  platform.flushFrame();
  platform.dispatchDocument('pointerup', pointer({
    clientX: 210,
    clientY: 1,
    target: destination,
  }));

  assert.deepEqual(ids(todo), ['a', 'b']);
  assert.deepEqual(ids(done), ['c']);
  assert.deepEqual(observed, ['a,b,c']);
});

test('createSortable restores the source before after-drag when next-frame DOM order mismatches', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const observed: string[] = [];
  const source = todo.fixtureChildren[1] as Element;
  const sortable = createSortable(todo, {
    ...options(),
    onChange: () => done.appendChild(source),
    onAfterDrag: (result) => {
      observed.push(`${result.reason}:${[...ids(todo), ...ids(done)].join(',')}`);
    },
  });
  sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]' });

  transfer(platform, todo, done);

  assert.deepEqual(ids(todo), ['a', 'b']);
  assert.deepEqual(ids(done), ['c']);
  assert.deepEqual(observed, ['state-not-committed:a,b,c']);
});

test('createSortable uses updateArea custom identity and selector for DOM transactions', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const itemId = (element: Element) => element.getAttribute('data-key') as string;
  for (const item of [...todo.fixtureChildren, ...done.fixtureChildren]) {
    item.setAttribute('data-key', `key-${item.getAttribute('data-sortable-id')}`);
    item.setAttribute('data-final-item', '');
  }
  const sortable = createSortable(todo, {
    ...options(),
    getItemId: itemId,
  });
  sortable.registerArea(done, {
    areaId: 'done',
    item: '[data-sortable-id]',
    getItemId: itemId,
  });
  sortable.updateArea('todo', {
    item: '[data-final-item]',
    getItemId: itemId,
  });
  sortable.updateArea('done', {
    item: '[data-final-item]',
    getItemId: itemId,
  });

  transfer(platform, todo, done);

  assert.deepEqual(ids(todo), ['a']);
  assert.deepEqual(ids(done), ['b', 'c']);
});

test('createSortable excludes its placeholder when an item selector matches every list item', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const reasons: string[] = [];
  const sortable = createSortable(todo, {
    areaId: 'todo',
    item: 'li',
    onAfterDrag: (result) => reasons.push(result.reason),
    onError: () => {},
  });
  sortable.registerArea(done, { areaId: 'done', item: 'li' });

  transfer(platform, todo, done);

  assert.deepEqual(ids(todo), ['a']);
  assert.deepEqual(ids(done), ['b', 'c']);
  assert.deepEqual(reasons, ['drop']);
});

test('createSortable rejects structural non-Element inputs with INVALID_ELEMENT', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const structuralValue = {
    ownerDocument: null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };

  assert.throws(
    () => createSortable(structuralValue as unknown as Element, options()),
    hasCode('INVALID_ELEMENT'),
  );
});

function transfer(
  platform: ReturnType<typeof fakePlatform>,
  todo: ReturnType<typeof area>,
  done: ReturnType<typeof area>,
): void {
  const source = todo.fixtureChildren[1] as Element;
  const start = pointer({ clientX: 10, clientY: 40, target: source });
  platform.setHits([source, todo]);
  todo.dispatch('pointerdown', start);
  platform.dispatchDocument('pointermove', pointer({ ...start, clientX: 14, target: source }));
  platform.flushFrame();
  const destination = done.fixtureChildren[0] as Element;
  platform.setHits([destination, done]);
  platform.dispatchDocument('pointermove', pointer({
    clientX: 210,
    clientY: 1,
    target: destination,
  }));
  platform.flushFrame();
  platform.dispatchDocument('pointerup', pointer({
    clientX: 210,
    clientY: 1,
    target: destination,
  }));
  platform.flushFrame();
}

function area(document: Document, left: number, itemIds: readonly string[]) {
  const element = fakeElement('UL', {
    ownerDocument: document,
    rect: { left, top: 0, right: left + 100, bottom: 100, width: 100, height: 100 },
  });
  itemIds.forEach((itemId, index) => {
    element.appendChild(fakeElement('LI', {
      ownerDocument: document,
      attributes: { 'data-sortable-id': itemId },
      rect: {
        left,
        top: index * 30,
        right: left + 100,
        bottom: index * 30 + 20,
        width: 100,
        height: 20,
      },
    }));
  });
  return element;
}

function ids(element: { fixtureChildren: readonly Element[] }): readonly string[] {
  return element.fixtureChildren.map((child) => (
    child.getAttribute('data-sortable-id') as string
  ));
}

test('externally emptying a registered list retains its footer before the first drop', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const header = fakeElement('HEADER', { ownerDocument: platform.document });
  const footer = fakeElement('FOOTER', { ownerDocument: platform.document });
  done.insertBefore(header, done.children[0]!); done.appendChild(footer);
  const sortable = createSortable(todo, { ...options(), group: 'lists' });
  sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]', group: 'lists' });
  done.removeChild(done.children[1]!);
  const source = todo.children[1]!;
  const start = pointer({ clientX: 10, clientY: 40, target: source });
  platform.setHits([source, todo]); todo.dispatch('pointerdown', start);
  platform.dispatchDocument('pointermove', pointer({ ...start, clientX: 16 })); platform.flushFrame();
  platform.setHits([done]);
  const end = pointer({ clientX: 210, clientY: 45, target: done });
  platform.dispatchDocument('pointermove', end); platform.flushFrame();
  assert.equal(done.children[1]?.hasAttribute('data-comins-sortable-placeholder'), true);
  platform.dispatchDocument('pointerup', end); platform.flushFrame();
  assert.deepEqual([...done.children], [header, source, footer]);
  sortable.destroy();
});


test('Vanilla old unregister preserves same-ID replacement and transaction registration', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const sortable = createSortable(todo, options());
  const old = sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]' });
  old();
  const current = sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]' });
  old();
  transfer(platform, todo, done);
  assert.deepEqual(ids(todo), ['a']);
  assert.deepEqual(ids(done), ['b', 'c']);
  assert.equal(done.getAttribute('data-comins-sortable-area'), 'done');
  sortable.destroy();
  current();
  current();
  assert.equal(done.hasAttribute('data-comins-sortable-area'), false);
});

test('Vanilla destroy releases all wrappers after a Core cleanup failure', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const sortable = createSortable(todo, options());
  const unregister = sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]' });
  const failure = new Error('remove listener');
  const remove = todo.removeEventListener.bind(todo);
  todo.removeEventListener = (
    type: string, listener: EventListenerOrEventListenerObject | null,
    options?: EventListenerOptions | boolean,
  ) => {
    if (listener !== null) remove(type, listener, options);
    if (type === 'pointerdown') throw failure;
  };
  assert.throws(() => sortable.destroy(), (error) => error === failure);
  assert.equal(todo.hasAttribute('data-comins-sortable-area'), false);
  assert.equal(done.hasAttribute('data-comins-sortable-area'), false);
  assert.doesNotThrow(unregister);
  assert.doesNotThrow(() => sortable.destroy());
});

test('Vanilla onAfterDrag can reenter unregister and destroy once', async () => {
  const { createSortable } = await import('../../../src/index.js');
  const platform = fakePlatform();
  const todo = area(platform.document, 0, ['a', 'b']);
  const done = area(platform.document, 200, ['c']);
  const reasons: string[] = [];
  const errors: unknown[] = [];
  const failure = new Error('callback');
  let unregister = () => {};
  const sortable = createSortable(todo, {
    ...options(),
    onAfterDrag(result) {
      reasons.push(result.reason);
      unregister();
      sortable.destroy();
      throw failure;
    },
    onError: (error) => errors.push(error),
  });
  unregister = sortable.registerArea(done, { areaId: 'done', item: '[data-sortable-id]' });
  const source = todo.fixtureChildren[0]!;
  const start = pointer({ clientX: 10, clientY: 10, target: source });
  platform.setHits([source, todo]);
  todo.dispatch('pointerdown', start);
  platform.dispatchDocument('pointermove', pointer({ ...start, clientX: 16 }));
  platform.flushFrame();
  sortable.destroy();
  unregister();
  assert.deepEqual(reasons, ['destroyed']);
  assert.deepEqual(errors, [failure]);
  assert.equal(platform.listenerCount(), 0);
  assert.equal(platform.frameCount(), 0);
});
