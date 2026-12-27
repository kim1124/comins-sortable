import assert from 'node:assert/strict';
import test from 'node:test';

import { createSortableScope, sortable } from '../../../src/svelte.js';
import { createSortableScopeInternal } from '../../../src/core/scope.js';
import { handleAfterDrag, createSvelteSortableScope } from '../../../src/svelte/scope.js';
import {
  createSvelteSortableAction,
  inspectSvelteActionForTest,
} from '../../../src/svelte/sortable.js';
import { svelteActionHarness } from '../helpers/framework-fixtures.js';
import { fakeElement, fakePlatform, pointer } from '../helpers/core-fixtures.js';

interface Task {
  id: string;
}

const todo = (): readonly Task[] => [{ id: 'a' }, { id: 'b' }];

function options(overrides: Partial<Parameters<typeof sortable<Task>>[1]> = {}) {
  return {
    areaId: 'todo',
    group: 'tasks',
    items: todo(),
    itemKey: 'id' as const,
    onItemsChange: () => undefined,
    ...overrides,
  };
}

test('action updates items and options without creating another registration', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.action();

  action.update({
    ...harness.options(),
    items: [{ id: 'b' }, { id: 'a' }],
    disabled: true,
  });

  assert.equal(harness.registrationCount('todo'), 1);
  assert.equal(harness.updateCount('todo'), 1);
  assert.equal(harness.area('todo')?.disabled, true);
});

test('action exposes committed items before refreshing changed Core options', () => {
  const platform = fakePlatform();
  const scope = createSvelteSortableScope<Task>(
    {},
    (scopeOptions) => createSortableScopeInternal(scopeOptions, platform),
  );
  const area = sortableArea(platform, 0, ['a', 'b']);
  const action = sortable(area as unknown as HTMLElement, options({
    scope,
    accept: () => true,
  }));

  const removed = area.fixtureChildren[1];
  assert.ok(removed);
  area.removeChild(removed);

  assert.doesNotThrow(() => action.update(options({
    scope,
    items: [{ id: 'a' }],
    accept: () => true,
  })));

  action.destroy();
  scope.destroy();
});

test('action destroys an action-owned scope idempotently', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.privateAction();

  action.destroy();
  action.destroy();

  assert.equal(harness.registrationCount('todo'), 0);
  assert.equal(harness.destroyCount(), 1);
  assert.equal(harness.retainedCallbackCount(), 0);
});

test('action update uses the latest item key and item callback without registration churn', () => {
  const harness = svelteActionHarness<Task>();
  const first = harness.action();
  const calls: (readonly Task[])[] = [];
  first.update(harness.options({
    items: [{ id: 'b' }, { id: 'a' }],
    itemKey: (item) => item.id,
    onItemsChange: (items) => calls.push(items),
  }));

  harness.trigger({
    operation: 'reorder', itemId: 'b',
    source: { areaId: 'todo', index: 0 }, destination: { areaId: 'todo', index: 1 },
    orders: [{ areaId: 'todo', itemIds: ['a', 'b'] }],
  });

  assert.deepEqual(calls, [[{ id: 'a' }, { id: 'b' }]]);
  assert.equal(harness.registrationCount('todo'), 1);
});

test('a shared Scope applies transfer setters before one enhanced change callback', () => {
  let coreCallbacks: import('../../../src/core.js').SortableScopeOptions = {};
  const calls: string[] = [];
  const scope = createSvelteSortableScope<Task>({
    onChange: (change) => calls.push(`change:${change.updates.map((update) => update.areaId).join(',')}`),
  }, (callbacks) => {
    coreCallbacks = callbacks;
    return {
      registerArea: () => () => undefined,
      updateArea: () => undefined,
      cancel: () => undefined,
      destroy: () => undefined,
    };
  });
  const todoNode = fakeElement('UL');
  const doneNode = fakeElement('UL');
  const todoAction = sortable(todoNode as unknown as HTMLElement, options({
    scope,
    onItemsChange: (items) => calls.push(`todo:${items.map((item) => item.id).join(',')}`),
  }));
  const doneAction = sortable(doneNode as unknown as HTMLElement, options({
    scope,
    areaId: 'done',
    items: [{ id: 'c' }],
    onItemsChange: (items) => calls.push(`done:${items.map((item) => item.id).join(',')}`),
  }));

  coreCallbacks.onChange?.({
    operation: 'transfer', itemId: 'b',
    source: { areaId: 'todo', index: 1 }, destination: { areaId: 'done', index: 1 },
    orders: [
      { areaId: 'todo', itemIds: ['a'] },
      { areaId: 'done', itemIds: ['c', 'b'] },
    ],
  });

  assert.deepEqual(calls, ['todo:a', 'done:c,b', 'change:todo,done']);
  todoAction.destroy();
  doneAction.destroy();
  scope.destroy();
});

test('a shared Scope prepares and applies the latest typed copy to only its destination', () => {
  let coreCallbacks: import('../../../src/core.js').SortableScopeOptions = {};
  const areaOptions = new Map<string, import('../../../src/core.js').SortableAreaOptions>();
  const calls: string[] = [];
  const scope = createSvelteSortableScope<Task>({
    onChange: (change) => calls.push(`change:${change.operation}`),
  }, (callbacks) => {
    coreCallbacks = callbacks;
    return {
      registerArea(_element, options) {
        areaOptions.set(options.areaId, options);
        return () => areaOptions.delete(options.areaId);
      },
      updateArea: () => undefined,
      cancel: () => undefined,
      destroy: () => undefined,
    };
  });
  const todoAction = sortable(fakeElement('UL') as unknown as HTMLElement, options({
    scope,
    items: [{ id: 'a' }],
    copyItem: (item) => ({ id: `${item.id}-copy` }),
    onItemsChange: () => calls.push('todo:set'),
  }));
  const doneAction = sortable(fakeElement('UL') as unknown as HTMLElement, options({
    scope,
    areaId: 'done',
    items: [{ id: 'c' }],
    onItemsChange: (items) => calls.push(`done:${items.map((item) => item.id).join(',')}`),
  }));
  const context = {
    itemId: 'a',
    source: { areaId: 'todo', index: 0 },
    destination: { areaId: 'done', index: 1 },
    pointer: {
      type: 'mouse' as const,
      clientX: 0,
      clientY: 0,
      deltaX: 0,
      deltaY: 0,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    },
  };

  assert.equal(areaOptions.get('todo')?.prepareCopy?.(context), 'a-copy');
  coreCallbacks.onChange?.({
    operation: 'copy',
    sourceItemId: 'a',
    itemId: 'a-copy',
    source: context.source,
    destination: context.destination,
    orders: [
      { areaId: 'todo', itemIds: ['a'] },
      { areaId: 'done', itemIds: ['c', 'a-copy'] },
    ],
  });

  assert.deepEqual(calls, ['done:c,a-copy', 'change:copy']);
  coreCallbacks.onAfterDrag?.({ status: 'dropped', reason: 'drop' });
  todoAction.destroy();
  doneAction.destroy();
  scope.destroy();
});

test('shared scopes remain usable after one action is destroyed', () => {
  const platform = fakePlatform();
  const scope = createSortableScope<Task>();
  const todoNode = fakeElement('UL', { ownerDocument: platform.document });
  const doneNode = fakeElement('UL', { ownerDocument: platform.document });
  const first = sortable(todoNode as unknown as HTMLElement, options({ scope }));
  const second = sortable(doneNode as unknown as HTMLElement, options({
    scope,
    areaId: 'done',
    items: [{ id: 'c' }],
  }));

  first.destroy();
  second.destroy();
  scope.destroy();
});

test('action replaces an area registration when its area ID or scope changes', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.action();
  const nextScope = createSvelteSortableScope<Task>({}, () => ({
    registerArea: () => () => undefined,
    updateArea: () => undefined,
    cancel: () => undefined,
    destroy: () => undefined,
  }));

  action.update(harness.options({ areaId: 'done', scope: nextScope }));

  assert.equal(harness.registrationCount('todo'), 0);
  action.destroy();
  nextScope.destroy();
});

test('a failed same-scope area transition restores the previous working registration', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.action();
  const duplicate = sortable(fakeElement('UL') as unknown as HTMLElement, harness.options({
    areaId: 'done', items: [{ id: 'c' }],
  }));

  assert.throws(() => action.update(harness.options({ areaId: 'done' })), {
    code: 'DUPLICATE_AREA_ID',
  });
  assert.equal(harness.registrationCount('todo'), 1);

  action.update(harness.options({ disabled: true }));
  assert.equal(harness.area('todo')?.disabled, true);
  duplicate.destroy();
  action.update(harness.options({ areaId: 'done' }));
  assert.equal(harness.registrationCount('done'), 1);
  action.destroy();
});

test('a Core registration failure restores the old area and later permits a valid transition', () => {
  const registrations = new Set<string>();
  let rejectDone = true;
  const scope = createSvelteSortableScope<Task>({}, () => ({
    registerArea(_element, areaOptions) {
      if (areaOptions.areaId === 'done' && rejectDone) throw new Error('Core registration failed');
      registrations.add(areaOptions.areaId);
      return () => registrations.delete(areaOptions.areaId);
    },
    updateArea: () => undefined,
    cancel: () => undefined,
    destroy: () => registrations.clear(),
  }));
  const action = sortable(fakeElement('UL') as unknown as HTMLElement, options({ scope }));

  assert.throws(() => action.update(options({ scope, areaId: 'done', items: [{ id: 'c' }] })), /Core registration failed/);
  assert.deepEqual([...registrations], ['todo']);
  rejectDone = false;
  action.update(options({ scope, areaId: 'done', items: [{ id: 'c' }] }));
  assert.deepEqual([...registrations], ['done']);
  action.destroy();
  scope.destroy();
});

test('a cross-scope todo-to-todo transition preserves its Core area marker and restores absence on destroy', () => {
  const platform = fakePlatform();
  const node = fakeElement('UL', { ownerDocument: platform.document });
  const firstScope = coreScope(platform);
  const secondScope = coreScope(platform);
  const action = sortable(node as unknown as HTMLElement, options({ scope: firstScope, items: [] }));

  action.update(options({ scope: secondScope, items: [] }));
  assert.equal(node.getAttribute('data-comins-sortable-area'), 'todo');

  action.destroy();
  assert.equal(node.hasAttribute('data-comins-sortable-area'), false);
  firstScope.destroy();
  secondScope.destroy();
});

test('a cross-scope todo-to-done transition keeps the new marker then restores the original attribute', () => {
  const platform = fakePlatform();
  const node = fakeElement('UL', {
    ownerDocument: platform.document,
    attributes: { 'data-comins-sortable-area': 'legacy-area' },
  });
  const firstScope = coreScope(platform);
  const secondScope = coreScope(platform);
  const action = sortable(node as unknown as HTMLElement, options({ scope: firstScope, items: [] }));

  action.update(options({ scope: secondScope, areaId: 'done', items: [] }));
  assert.equal(node.getAttribute('data-comins-sortable-area'), 'done');

  action.destroy();
  assert.equal(node.getAttribute('data-comins-sortable-area'), 'legacy-area');
  firstScope.destroy();
  secondScope.destroy();
});

test('a failed cross-scope candidate restores the old marker and later transition succeeds', () => {
  const platform = fakePlatform();
  const node = fakeElement('UL', { ownerDocument: platform.document });
  const firstScope = coreScope(platform);
  const validScope = coreScope(platform);
  const failingScope = createSvelteSortableScope<Task>({}, () => ({
    registerArea: () => { throw new Error('candidate Core registration failed'); },
    updateArea: () => undefined,
    cancel: () => undefined,
    destroy: () => undefined,
  }));
  const action = sortable(node as unknown as HTMLElement, options({ scope: firstScope, items: [] }));

  assert.throws(() => action.update(options({ scope: failingScope, areaId: 'done', items: [] })), /candidate Core registration failed/);
  assert.equal(node.getAttribute('data-comins-sortable-area'), 'todo');
  action.update(options({ scope: validScope, areaId: 'done', items: [] }));
  assert.equal(node.getAttribute('data-comins-sortable-area'), 'done');

  action.destroy();
  assert.equal(node.hasAttribute('data-comins-sortable-area'), false);
  firstScope.destroy();
  failingScope.destroy();
  validScope.destroy();
});

test('final action destroy restores an initial area marker exactly', () => {
  const platform = fakePlatform();
  const node = fakeElement('UL', {
    ownerDocument: platform.document,
    attributes: { 'data-comins-sortable-area': 'existing-area' },
  });
  const scope = coreScope(platform);
  const action = sortable(node as unknown as HTMLElement, options({ scope, items: [] }));

  action.destroy();
  assert.equal(node.getAttribute('data-comins-sortable-area'), 'existing-area');
  scope.destroy();
});

test('a failed private Scope transition destroys only its new private candidate', () => {
  const harness = svelteActionHarness<Task>();
  let candidateDestroys = 0;
  const action = createSvelteSortableAction(harness.element, harness.options(), () => (
    createSvelteSortableScope<Task>({}, () => ({
      registerArea: () => { throw new Error('candidate registration failed'); },
      updateArea: () => undefined,
      cancel: () => undefined,
      destroy: () => { candidateDestroys += 1; },
    }))
  ));

  assert.throws(() => action.update({
    areaId: 'todo', group: 'tasks', items: todo(), itemKey: 'id', onItemsChange: () => undefined,
  }), /candidate registration failed/);
  assert.equal(candidateDestroys, 1);
  assert.equal(harness.registrationCount('todo'), 1);
  action.destroy();
});

test('initial private registration failure destroys its owned Scope candidate', () => {
  let destroys = 0;
  assert.throws(() => createSvelteSortableAction(
    fakeElement('UL') as unknown as HTMLElement,
    { areaId: 'todo', items: todo(), itemKey: 'id', onItemsChange: () => undefined },
    () => createSvelteSortableScope<Task>({}, () => ({
      registerArea: () => { throw new Error('initial registration failed'); },
      updateArea: () => undefined,
      cancel: () => undefined,
      destroy: () => { destroys += 1; },
    })),
  ), /initial registration failed/);
  assert.equal(destroys, 1);
});

test('a destroyed supplied Scope fails a transition without detaching the old action', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.action();
  const destroyedScope = createSvelteSortableScope<Task>({}, () => ({
    registerArea: () => () => undefined,
    updateArea: () => undefined,
    cancel: () => undefined,
    destroy: () => undefined,
  }));
  destroyedScope.destroy();

  assert.throws(() => action.update(harness.options({ scope: destroyedScope })), {
    code: 'INVALID_OPTION',
  });
  assert.equal(harness.registrationCount('todo'), 1);
  action.destroy();
});

test('destroy clears action references and later updates are no-ops', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.privateAction();

  action.destroy();
  action.update(harness.options());

  assert.deepEqual(inspectSvelteActionForTest(action), {
    hasNode: false, hasOptions: false, hasScope: false, hasCreateScope: false, hasRegistration: false,
  });
  assert.equal(harness.registrationCount('todo'), 0);
});

test('destroying a shared Scope drains all action registrations and stale action cleanup is safe', () => {
  const harness = svelteActionHarness<Task>();
  const first = harness.action();
  const second = sortable(fakeElement('UL') as unknown as HTMLElement, harness.options({
    areaId: 'done', items: [{ id: 'c' }],
  }));

  harness.scope.destroy();
  first.destroy();
  second.destroy();

  assert.equal(harness.registrationCount('todo'), 0);
  assert.equal(harness.registrationCount('done'), 0);
  assert.equal(harness.retainedCallbackCount(), 0);
});

test('a cancelled drag rolls back before the consumer callback and preserves rollback errors', () => {
  const calls: string[] = [];
  const rollbackError = new Error('rollback failed');
  assert.throws(() => handleAfterDrag({
    finish() {},
    rollback() { throw rollbackError; },
  }, {
    onAfterDrag: () => calls.push('after'),
  }, { status: 'cancelled', reason: 'escape' }), (error) => error === rollbackError);

  assert.deepEqual(calls, ['after']);
});

test('Core rejects zero-child controlled bindings before any consumer callback', () => {
  const platform = fakePlatform();
  const errors: unknown[] = [];
  let consumerCalls = 0;
  const scope = createSvelteSortableScope<Task>({
    onBeforeDragStart: () => { consumerCalls += 1; },
    onChange: () => { consumerCalls += 1; },
    onAfterDrag: () => { consumerCalls += 1; },
    onError: (error) => errors.push(error),
  }, (scopeOptions) => createSortableScopeInternal(scopeOptions, platform));
  const sourceArea = fakeElement('UL', { ownerDocument: platform.document, selectors: [':scope > *'] });
  const source = fakeElement('LI', { ownerDocument: platform.document, selectors: [':scope > *'] });
  sourceArea.appendChild(source);
  const emptyDestination = fakeElement('UL', { ownerDocument: platform.document, selectors: [':scope > *'] });
  const sourceAction = sortable(sourceArea as unknown as HTMLElement, options({ scope, items: [{ id: 'a' }] }));
  const destinationAction = sortable(emptyDestination as unknown as HTMLElement, options({
    scope, areaId: 'done', items: [{ id: 'b' }],
  }));
  const down = pointer({ target: source, clientX: 1, clientY: 1 });
  platform.setHits([source, sourceArea]);
  sourceArea.dispatch('pointerdown', down);
  platform.dispatchDocument('pointermove', pointer({ ...down, target: source, clientX: 5 }));
  platform.flushFrame();

  assert.equal((errors[0] as { code?: string }).code, 'INVALID_ELEMENT');
  assert.equal(consumerCalls, 0);
  sourceAction.destroy();
  destinationAction.destroy();
  scope.destroy();
});

test('an absent Svelte onError falls back to the Core platform reporter', () => {
  const platform = fakePlatform();
  const scope = createSvelteSortableScope<Task>({}, (scopeOptions) => (
    createSortableScopeInternal(scopeOptions, platform)
  ));
  const sourceArea = fakeElement('UL', { ownerDocument: platform.document, selectors: [':scope > *'] });
  const source = fakeElement('LI', { ownerDocument: platform.document, selectors: [':scope > *'] });
  sourceArea.appendChild(source);
  const emptyDestination = fakeElement('UL', { ownerDocument: platform.document, selectors: [':scope > *'] });
  const sourceAction = sortable(sourceArea as unknown as HTMLElement, options({ scope, items: [{ id: 'a' }] }));
  const destinationAction = sortable(emptyDestination as unknown as HTMLElement, options({
    scope, areaId: 'done', items: [{ id: 'b' }],
  }));
  const down = pointer({ target: source, clientX: 1, clientY: 1 });
  platform.setHits([source, sourceArea]);
  sourceArea.dispatch('pointerdown', down);
  platform.dispatchDocument('pointermove', pointer({ ...down, target: source, clientX: 5 }));
  platform.flushFrame();

  assert.equal((platform.reports[0] as { code?: string }).code, 'INVALID_ELEMENT');
  sourceAction.destroy();
  destinationAction.destroy();
  scope.destroy();
});

test('real Core reports a consumer after-drag error after the action rolls back state', () => {
  const platform = fakePlatform();
  const consumerError = new Error('consumer after-drag failed');
  const errors: unknown[] = [];
  const afterReasons: string[] = [];
  let todoItems: readonly Task[] = [{ id: 'a' }, { id: 'b' }];
  let doneItems: readonly Task[] = [{ id: 'c' }];
  const scope = createSvelteSortableScope<Task>({
    onAfterDrag: (result) => {
      afterReasons.push(result.reason);
      throw consumerError;
    },
    onError: (error) => errors.push(error),
  }, (scopeOptions) => createSortableScopeInternal(scopeOptions, platform));
  const sourceArea = sortableArea(platform, 0, ['a', 'b']);
  const destinationArea = sortableArea(platform, 200, ['c']);
  const sourceAction = sortable(sourceArea as unknown as HTMLElement, options({
    scope,
    items: todoItems,
    onItemsChange: (items) => { todoItems = items; },
  }));
  const destinationAction = sortable(destinationArea as unknown as HTMLElement, options({
    scope,
    areaId: 'done',
    items: doneItems,
    onItemsChange: (items) => { doneItems = items; },
  }));
  const source = sourceArea.fixtureChildren[1] as Element;
  const destination = destinationArea.fixtureChildren[0] as Element;
  const down = pointer({ target: source, clientX: 10, clientY: 40 });
  platform.setHits([source, sourceArea]);
  sourceArea.dispatch('pointerdown', down);
  platform.dispatchDocument('pointermove', pointer({ ...down, target: source, clientX: 14 }));
  platform.flushFrame();
  platform.setHits([destination, destinationArea]);
  platform.dispatchDocument('pointermove', pointer({
    ...down, target: destination, clientX: 210, clientY: 1,
  }));
  platform.flushFrame();
  platform.dispatchDocument('pointerup', pointer({
    ...down, target: destination, clientX: 210, clientY: 1,
  }));
  platform.flushFrame();

  assert.deepEqual(todoItems, [{ id: 'a' }, { id: 'b' }]);
  assert.deepEqual(doneItems, [{ id: 'c' }]);
  assert.deepEqual(afterReasons, ['state-not-committed']);
  assert.deepEqual(errors, [consumerError]);
  sourceAction.destroy();
  destinationAction.destroy();
  scope.destroy();
});

function sortableArea(
  platform: ReturnType<typeof fakePlatform>,
  left: number,
  itemIds: readonly string[],
) {
  const area = fakeElement('UL', {
    ownerDocument: platform.document,
    rect: { left, top: 0, right: left + 100, bottom: 100, width: 100, height: 100 },
  });
  itemIds.forEach((itemId, index) => {
    area.appendChild(fakeElement('LI', {
      ownerDocument: platform.document,
      attributes: { 'data-sortable-id': itemId },
      rect: {
        left, top: index * 30, right: left + 100, bottom: index * 30 + 20, width: 100, height: 20,
      },
      selectors: [':scope > *'],
    }));
  });
  return area;
}

function coreScope(platform: ReturnType<typeof fakePlatform>) {
  return createSvelteSortableScope<Task>(
    {},
    (scopeOptions) => createSortableScopeInternal(scopeOptions, platform),
  );
}

test('Svelte action compares and forwards renderer functions without registration churn', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.action();
  const first = () => undefined;
  const second = () => undefined;
  const next = { ...harness.options(), placeholder: { render: first }, dragOverlay: { render: first } };
  action.update(next);
  assert.equal(harness.area('todo')?.placeholder?.render, first);
  assert.equal(harness.area('todo')?.dragOverlay?.render, first);
  assert.equal(harness.updateCount('todo'), 1);
  action.update({ ...next, placeholder: { render: first }, dragOverlay: { render: first } });
  assert.equal(harness.updateCount('todo'), 1);
  action.update({ ...next, placeholder: { render: second } });
  assert.equal(harness.updateCount('todo'), 2);
  action.update({ ...next, placeholder: { render: second }, dragOverlay: { render: second } });
  assert.equal(harness.updateCount('todo'), 3);
  assert.equal(harness.area('todo')?.dragOverlay?.render, second);
  assert.equal(harness.registrationCount('todo'), 1);
  action.destroy();
});

test('an inline option update survives an item that its previous list still holds', () => {
  const platform = fakePlatform();
  const errors: unknown[] = [];
  const scope = createSvelteSortableScope<Task>(
    { onError: (error) => errors.push(error) },
    (scopeOptions) => createSortableScopeInternal(scopeOptions, platform),
  );
  const item = () => fakeElement('DIV', { ownerDocument: platform.document, selectors: [':scope > *'] });
  const areas = { todo: fakeElement('DIV', { ownerDocument: platform.document }), done: fakeElement('DIV', { ownerDocument: platform.document }) };
  const items: Record<'todo' | 'done', readonly Task[]> = { todo: [{ id: 'a' }], done: [{ id: 'b' }, { id: 'c' }] };
  const areaOptions = (areaId: 'todo' | 'done') => options({
    scope, areaId, items: items[areaId], group: { name: 'tasks' }, accept: () => true,
  });
  for (const areaId of ['todo', 'done'] as const) items[areaId].forEach(() => areas[areaId].appendChild(item()));
  const actions = {
    todo: sortable(areas.todo as unknown as HTMLElement, areaOptions('todo')),
    done: sortable(areas.done as unknown as HTMLElement, areaOptions('done')),
  };

  // Svelte patches a list and updates its action before it reaches the next list.
  items.todo = [{ id: 'a' }, { id: 'b' }];
  items.done = [{ id: 'c' }];
  areas.todo.appendChild(item());
  actions.todo.update(areaOptions('todo'));
  areas.done.fixtureChildren[0]!.remove();
  actions.done.update(areaOptions('done'));

  const source = areas.todo.fixtureChildren[0]!;
  const start = pointer({ clientX: 0, clientY: 0, target: source });
  platform.setHits([source, areas.todo]);
  areas.todo.dispatch('pointerdown', start);
  platform.dispatchDocument('pointermove', { ...start, clientX: 10 });
  platform.flushFrame();
  assert.equal(source.hasAttribute('data-comins-sortable-dragging'), true);
  assert.deepEqual(errors, []);
  scope.destroy();
});

test('changing only the item selector reaches Core so the newly selected item can be dragged', () => {
  const platform = fakePlatform();
  const errors: unknown[] = [];
  const scope = createSvelteSortableScope<Task>(
    { onError: (error) => errors.push(error) },
    (scopeOptions) => createSortableScopeInternal(scopeOptions, platform),
  );
  const area = fakeElement('DIV', { ownerDocument: platform.document });
  const [first, second] = ['.first', '.second'].map((selector) => (
    fakeElement('DIV', { ownerDocument: platform.document, selectors: [selector] })
  )) as [ReturnType<typeof fakeElement>, ReturnType<typeof fakeElement>];
  area.appendChild(first);
  area.appendChild(second);
  const current = options({ scope, items: [{ id: 'a' }], item: '.first' });
  const action = sortable(area as unknown as HTMLElement, current);
  action.update({ ...current, item: '.second' });

  const press = (target: typeof first) => {
    const start = pointer({ clientX: 0, clientY: 0, target });
    platform.setHits([target, area]);
    area.dispatch('pointerdown', start);
    platform.dispatchDocument('pointermove', { ...start, clientX: 10 });
    platform.flushFrame();
    const dragging = target.hasAttribute('data-comins-sortable-dragging');
    platform.dispatchDocument('pointerup', { ...start, clientX: 10 });
    return dragging;
  };
  assert.equal(press(first), false);
  assert.equal(press(second), true);
  assert.deepEqual(errors, []);
  scope.destroy();
});

test('a failed option update leaves Core with the previous options', () => {
  const platform = fakePlatform();
  const scope = createSvelteSortableScope<Task>({}, (scopeOptions) => createSortableScopeInternal(scopeOptions, platform));
  const area = sortableArea(platform, 0, ['a', 'b']);
  const current = options({ scope });
  const action = sortable(area as unknown as HTMLElement, current);

  // The removed item is still in the DOM, for example during an outro transition.
  assert.throws(() => action.update({ ...current, items: [{ id: 'a' }], disabled: true }), { code: 'INVALID_ELEMENT' });
  area.fixtureChildren[1]!.remove();
  action.update({ ...current, items: [{ id: 'a' }] });

  const source = area.fixtureChildren[0]!;
  const start = pointer({ clientX: 0, clientY: 0, target: source });
  platform.setHits([source, area]);
  area.dispatch('pointerdown', start);
  platform.dispatchDocument('pointermove', { ...start, clientX: 10 });
  platform.flushFrame();
  assert.equal(source.hasAttribute('data-comins-sortable-dragging'), true);
  scope.destroy();
});

test('an item selector can change in the update that moves an item between areas', () => {
  const platform = fakePlatform();
  const scope = createSvelteSortableScope<Task>({}, (scopeOptions) => createSortableScopeInternal(scopeOptions, platform));
  const item = () => fakeElement('DIV', { ownerDocument: platform.document, selectors: ['.old', '.new'] });
  const mount = (areaId: string, items: readonly Task[]) => {
    const element = fakeElement('DIV', { ownerDocument: platform.document });
    items.forEach(() => element.appendChild(item()));
    const next = (nextItems: readonly Task[], selector: string) => options({ scope, areaId, items: nextItems, item: selector });
    const action = sortable(element as unknown as HTMLElement, next(items, '.old'));
    return { element, update: (nextItems: readonly Task[], selector: string) => action.update(next(nextItems, selector)) };
  };
  const todoArea = mount('todo', [{ id: 'a' }]);
  const doneArea = mount('done', [{ id: 'b' }, { id: 'c' }]);
  // The first list already holds b while the second one has not been patched yet.
  todoArea.element.appendChild(item());
  todoArea.update([{ id: 'a' }, { id: 'b' }], '.new');
  doneArea.element.fixtureChildren[0]!.remove();
  doneArea.update([{ id: 'c' }], '.new');
  scope.destroy();
});

test('an unchanged item selector does not update Core', () => {
  const harness = svelteActionHarness<Task>();
  const action = harness.action();
  action.update({ ...harness.options(), item: ':scope > *' });
  assert.equal(harness.updateCount('todo'), 0);
  action.update({ ...harness.options(), item: '.card' });
  assert.equal(harness.updateCount('todo'), 1);
  assert.equal(harness.area('todo')?.item, '.card');
  action.update({ ...harness.options(), item: '.card' });
  assert.equal(harness.updateCount('todo'), 1);
  action.destroy();
});

/** Two areas in one group whose options, including the item key, are recreated on every update. */
function keyedAreas(platform: ReturnType<typeof fakePlatform>, group: () => string | { name: string } = () => ({ name: 'tasks' })) {
  type Keyed = Task & { code: string };
  const scope = createSvelteSortableScope<Keyed>({}, (scopeOptions) => createSortableScopeInternal(scopeOptions, platform));
  const item = () => fakeElement('DIV', { ownerDocument: platform.document, selectors: [':scope > *'] });
  const mount = (areaId: string, items: readonly Keyed[]) => {
    const element = fakeElement('DIV', { ownerDocument: platform.document });
    items.forEach(() => element.appendChild(item()));
    const next = (nextItems: readonly Keyed[], itemKey: 'id' | 'code' | ((value: Keyed) => string), nextAreaId = areaId) => ({
      scope, areaId: nextAreaId, items: nextItems, itemKey, group: group(), onItemsChange: () => undefined,
    });
    const action = sortable<Keyed>(element as unknown as HTMLElement, next(items, (value) => value.id));
    return { element, item, update: (...args: Parameters<typeof next>) => action.update(next(...args)) };
  };
  return { scope, mount };
}

for (const inline of [true, false]) test(`changing the item key to a field with duplicates fails on every such update (inline group=${inline})`, () => {
  const { scope, mount } = keyedAreas(fakePlatform(), inline ? undefined : () => 'tasks');
  const items = [{ id: 'a', code: 'x' }, { id: 'b', code: 'x' }];
  const area = mount('todo', items);
  assert.throws(() => area.update(items, 'code'), { code: 'DUPLICATE_ITEM_ID' });
  assert.throws(() => area.update(items, (value) => value.code), { code: 'DUPLICATE_ITEM_ID' });
  area.update(items, 'id');
  scope.destroy();
});

for (const [areaId, copied] of [['todo', false], ['renamed', false], ['renamed', true]] as const) test(`a refused item key is refused again for new item objects (${areaId}, copied=${copied})`, () => {
  const { scope, mount } = keyedAreas(fakePlatform());
  const items = [{ id: 'a', code: 'x' }];
  const todo = mount('todo', items);
  const others = [{ id: 'x', code: 'y' }];
  const done = mount('done', others);
  assert.throws(() => todo.update(copied ? [{ ...items[0]! }] : items, (value) => value.code, areaId), { code: 'DUPLICATE_ITEM_ID' });
  assert.throws(() => todo.update([{ ...items[0]! }], (value) => value.code), { code: 'DUPLICATE_ITEM_ID' });
  todo.update(items, (value) => value.id);
  // An accepted key ends the extra checks: equal IDs do not read the group again.
  const reads: string[] = [];
  done.update(others, (value) => { reads.push(value.id); return value.id; });
  reads.length = 0;
  todo.update([{ ...items[0]! }], (value) => value.id);
  assert.deepEqual(reads, []);
  scope.destroy();
});

test('an inline item key that yields the same IDs is not an identity change', () => {
  const { scope, mount } = keyedAreas(fakePlatform());
  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id, code: id })) as [Task & { code: string }, Task & { code: string }, Task & { code: string }];
  const todo = mount('todo', [a]);
  const done = mount('done', [b, c]);
  // The first list already holds b while the second one has not been patched yet.
  todo.element.appendChild(todo.item());
  todo.update([a, b], (value) => value.id);
  done.element.fixtureChildren[0]!.remove();
  done.update([c], (value) => value.id);
  scope.destroy();
});

test('an inline item key is only asked about the items it was created with', () => {
  const { scope, mount } = keyedAreas(fakePlatform());
  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id, code: id })) as [Task & { code: string }, Task & { code: string }, Task & { code: string }];
  const keyFor = (items: readonly Task[]) => {
    const ids = new Map(items.map((value) => [value, value.id]));
    return (value: Task) => ids.get(value) as string;
  };
  const todo = mount('todo', [a]);
  const done = mount('done', [b, c]);
  todo.update([a], keyFor([a]));
  done.update([b, c], keyFor([b, c]));
  todo.element.appendChild(todo.item());
  todo.update([a, b], keyFor([a, b]));
  done.element.fixtureChildren[0]!.remove();
  done.update([c], keyFor([c]));
  scope.destroy();
});
