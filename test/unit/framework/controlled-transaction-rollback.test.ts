import assert from 'node:assert/strict';
import test from 'node:test';

import type { SortableChange } from '../../../src/core/model.js';
import { createSortableTree } from '../../../src/core/tree.js';
import type { FrameworkAreaBinding } from '../../../src/framework/bindings.js';
import { BindingRegistry } from '../../../src/framework/bindings.js';
import { ControlledTransaction } from '../../../src/framework/controlled-transaction.js';
import { renderedArea } from '../helpers/framework-fixtures.js';
import { hasCode } from '../helpers/core-fixtures.js';

interface Item {
  id: string;
  title?: string;
}

interface Area {
  items: readonly Item[];
  binding: FrameworkAreaBinding<Item>;
}

/**
 * Controlled areas that share one registry. With `queue`, setters defer their
 * state writes like a framework render queue; getters keep returning the last
 * committed value until the queue is flushed.
 */
function harness(initial: Record<string, readonly Item[]>, options: {
  queue?: (() => void)[];
  onSet?: (areaId: string, items: readonly Item[]) => void;
} = {}) {
  const registry = new BindingRegistry<Item>();
  const areas: Record<string, Area> = {};
  const calls: string[] = [];
  for (const [areaId, items] of Object.entries(initial)) {
    const area: Area = {
      items,
      binding: {
        ...renderedArea(areaId, 'tasks', items),
        getItems: () => area.items,
        setItems: (next) => {
          calls.push(`${areaId}:${next.map((item) => item.id).join(',')}`);
          const write = () => { area.items = next; };
          if (options.queue === undefined) write();
          else options.queue.push(write);
          options.onSet?.(areaId, next);
        },
      },
    };
    areas[areaId] = area;
    registry.register(area.binding);
  }
  return { areas, calls, registry };
}

const idsOf = (items: readonly Item[]) => items.map((item) => item.id);

function transfer(itemIds: readonly string[], orders: SortableChange['orders']): SortableChange {
  return {
    operation: 'transfer',
    itemId: itemIds[0]!,
    ...(itemIds.length > 1 ? { itemIds } : {}),
    source: { areaId: 'todo', index: 1 },
    destination: { areaId: 'done', index: 1 },
    orders,
  };
}

const singleTransfer = () => transfer(['b'], [
  { areaId: 'todo', itemIds: ['a'] },
  { areaId: 'done', itemIds: ['c', 'b'] },
]);

test('rollback restores only the moved item and keeps later external additions and renames', () => {
  const { areas, calls, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  areas.done!.items = [{ id: 'c', title: 'renamed' }, { id: 'b', title: 'edited' }];
  areas.todo!.items = [...areas.todo!.items, { id: 'd' }];
  calls.length = 0;

  transaction.rollback();

  assert.deepEqual(calls, ['done:c', 'todo:a,b,d']);
  assert.deepEqual(areas.done!.items, [{ id: 'c', title: 'renamed' }]);
  assert.deepEqual(areas.todo!.items, [{ id: 'a' }, { id: 'b', title: 'edited' }, { id: 'd' }]);
});

test('rollback respects a nonmoved removal and keeps nonmoved object identity', () => {
  const { areas, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }, { id: 'x' }],
    done: [{ id: 'c' }],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(transfer(['b'], [
    { areaId: 'todo', itemIds: ['a', 'x'] },
    { areaId: 'done', itemIds: ['c', 'b'] },
  ]));
  const x = areas.todo!.items[1]!;
  areas.todo!.items = [x];

  transaction.rollback();

  assert.deepEqual(idsOf(areas.todo!.items), ['b', 'x']);
  assert.equal(areas.todo!.items[1], x);
  assert.deepEqual(idsOf(areas.done!.items), ['c']);
});

test('rollback respects an external relocation to another registered area', () => {
  const { areas, calls, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
    archive: [],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  areas.archive!.items = [areas.done!.items[1]!];
  areas.done!.items = [areas.done!.items[0]!];
  calls.length = 0;

  transaction.rollback();

  assert.deepEqual(calls, ['done:c', 'todo:a']);
  assert.deepEqual(idsOf(areas.archive!.items), ['b']);
});

test('queued destination removal still restores the moved item to its source (delayed reflection)', () => {
  const queue: (() => void)[] = [];
  const { areas, calls, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
  }, { queue });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  for (const write of queue.splice(0)) write();
  areas.done!.items = [{ id: 'c', title: 'renamed' }, areas.done!.items[1]!, { id: 'd' }];
  calls.length = 0;

  transaction.rollback();

  assert.deepEqual(calls, ['done:c,d', 'todo:a,b']);
  assert.deepEqual(idsOf(areas.done!.items), ['c', 'b', 'd']);
  for (const write of queue.splice(0)) write();
  assert.deepEqual(areas.done!.items, [{ id: 'c', title: 'renamed' }, { id: 'd' }]);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
});

test('multi-item rollback restores safe items and keeps one already moved to a third area', () => {
  const { areas, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b1' }, { id: 'b2' }, { id: 'x' }],
    done: [{ id: 'c' }],
    third: [],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(transfer(['b1', 'b2'], [
    { areaId: 'todo', itemIds: ['a', 'x'] },
    { areaId: 'done', itemIds: ['c', 'b1', 'b2'] },
  ]));
  const b2 = areas.done!.items[2]!;
  areas.done!.items = areas.done!.items.slice(0, 2);
  areas.third!.items = [b2];

  transaction.rollback();

  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b1', 'x']);
  assert.deepEqual(idsOf(areas.done!.items), ['c']);
  assert.deepEqual(areas.third!.items, [b2]);
});

test('a destination setter that relocates one item blocks only that item and reports it', () => {
  let relocate = false;
  const state = harness({
    todo: [{ id: 'a' }, { id: 'b1' }, { id: 'b2' }],
    done: [{ id: 'c' }],
    third: [],
  }, {
    onSet: (areaId) => {
      if (!relocate || areaId !== 'done') return;
      relocate = false;
      // The application moves b2 to a third area instead of discarding it.
      state.areas.third!.items = [{ id: 'b2', title: 'kept' }];
    },
  });
  const { areas, registry } = state;
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(transfer(['b1', 'b2'], [
    { areaId: 'todo', itemIds: ['a'] },
    { areaId: 'done', itemIds: ['c', 'b1', 'b2'] },
  ]));
  relocate = true;

  assert.throws(() => transaction.rollback(), hasCode('DUPLICATE_ITEM_ID'));
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b1']);
  assert.deepEqual(idsOf(areas.done!.items), ['c']);
  assert.deepEqual(areas.third!.items, [{ id: 'b2', title: 'kept' }]);
});

test('an emptied destination that unregisters after removal still restores the source', () => {
  const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [] }, {
    onSet: (areaId, items) => {
      if (areaId === 'done' && items.length === 0) state.registry.unregister('done');
    },
  });
  const transaction = new ControlledTransaction(state.registry, () => undefined);
  transaction.apply(transfer(['b'], [
    { areaId: 'todo', itemIds: ['a'] },
    { areaId: 'done', itemIds: ['b'] },
  ]));

  transaction.rollback();

  assert.deepEqual(idsOf(state.areas.todo!.items), ['a', 'b']);
  assert.deepEqual(state.areas.done!.items, []);
});

test('a detached destination that still holds the item blocks the source write for it', () => {
  const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const { areas, registry } = state;
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  const held = areas.done!.items;
  const original = areas.done!.binding;
  // The destination ignores the restore and is replaced by a new binding.
  original.setItems = () => {
    registry.unregister('done');
    registry.register({ ...renderedArea('done', 'tasks', held), getItems: () => held });
  };
  original.getItems = () => held;

  assert.throws(() => transaction.rollback(), hasCode('DUPLICATE_ITEM_ID'));
  assert.deepEqual(idsOf(areas.todo!.items), ['a']);
});

test('preflight read or ID failures reject rollback before any setter', () => {
  for (const failure of ['getItems', 'getItemId'] as const) {
    const { areas, calls, registry } = harness({
      todo: [{ id: 'a' }, { id: 'b' }],
      done: [{ id: 'c' }],
    });
    const transaction = new ControlledTransaction(registry, () => undefined);
    transaction.apply(singleTransfer());
    calls.length = 0;
    if (failure === 'getItems') {
      areas.done!.binding.getItems = () => { throw new Error('read failed'); };
    } else {
      areas.done!.binding.getItemId = () => { throw new Error('id failed'); };
    }

    assert.throws(() => transaction.rollback(), /read failed|id failed/);
    assert.deepEqual(calls, []);
  }
});

test('preflight duplicates and detached ownership ambiguity reject rollback before any setter', () => {
  const duplicate = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const first = new ControlledTransaction(duplicate.registry, () => undefined);
  first.apply(singleTransfer());
  duplicate.areas.todo!.items = [{ id: 'a' }, { id: 'b' }];
  duplicate.calls.length = 0;
  assert.throws(() => first.rollback(), hasCode('DUPLICATE_ITEM_ID'));
  assert.deepEqual(duplicate.calls, []);

  const ambiguous = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const second = new ControlledTransaction(ambiguous.registry, () => undefined);
  second.apply(singleTransfer());
  ambiguous.registry.unregister('done');
  ambiguous.registry.register({
    ...renderedArea('done', 'tasks', [{ id: 'c' }, { id: 'b' }]),
  });
  ambiguous.calls.length = 0;
  assert.throws(() => second.rollback(), hasCode('DUPLICATE_ITEM_ID'));
  assert.deepEqual(ambiguous.calls, []);
});

test('a read failure after the destination write stops the unsafe source write', () => {
  const { areas, calls, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  calls.length = 0;
  const read = areas.done!.binding.getItems;
  let reads = 0;
  areas.done!.binding.getItems = () => {
    reads += 1;
    if (calls.length > 0) throw new Error('post-write read failed');
    return read();
  };

  assert.throws(() => transaction.rollback(), /post-write read failed/);
  assert.ok(reads > 0);
  assert.deepEqual(calls, ['done:c']);
  assert.deepEqual(idsOf(areas.todo!.items), ['a']);
});

test('reorder rollback restores moved items next to surviving anchors and keeps external edits', () => {
  const { areas, calls, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply({
    operation: 'reorder',
    itemId: 'c',
    source: { areaId: 'todo', index: 2 },
    destination: { areaId: 'todo', index: 0 },
    orders: [{ areaId: 'todo', itemIds: ['c', 'a', 'b', 'd'] }],
  });
  areas.todo!.items = [
    { id: 'c', title: 'edited' },
    { id: 'a' },
    { id: 'd' },
    { id: 'e' },
  ];
  calls.length = 0;

  transaction.rollback();

  assert.deepEqual(calls, ['todo:a,c,d,e']);
  assert.deepEqual(areas.todo!.items[1], { id: 'c', title: 'edited' });
});

test('reorder rollback respects a moved item deleted or relocated by the application', () => {
  const { areas, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    third: [],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply({
    operation: 'reorder',
    itemId: 'c',
    itemIds: ['b', 'c'],
    source: { areaId: 'todo', index: 1 },
    destination: { areaId: 'todo', index: 0 },
    orders: [{ areaId: 'todo', itemIds: ['b', 'c', 'a'] }],
  });
  areas.todo!.items = [{ id: 'c' }, { id: 'a' }];
  areas.third!.items = [{ id: 'b' }];

  transaction.rollback();

  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'c']);
  assert.deepEqual(idsOf(areas.third!.items), ['b']);
});

test('same-area swap rollback restores both swapped items around current items', () => {
  const { areas, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply({
    operation: 'swap',
    itemId: 'a',
    swapItemId: 'c',
    source: { areaId: 'todo', index: 0 },
    destination: { areaId: 'todo', index: 2 },
    orders: [{ areaId: 'todo', itemIds: ['c', 'b', 'a'] }],
  });
  areas.todo!.items = [...areas.todo!.items, { id: 'z' }];

  transaction.rollback();

  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b', 'c', 'z']);
});

test('copy rollback removes the copy only from its destination and keeps a relocated copy', () => {
  const copyContext = {
    itemId: 'a',
    source: { areaId: 'todo', index: 0 },
    destination: { areaId: 'done', index: 1 },
    pointer: {
      type: 'mouse' as const, clientX: 0, clientY: 0, deltaX: 0, deltaY: 0,
      altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
    },
  };
  const copyChange: SortableChange = {
    operation: 'copy',
    sourceItemId: 'a',
    itemId: 'a-copy',
    source: { areaId: 'todo', index: 0 },
    destination: { areaId: 'done', index: 1 },
    orders: [
      { areaId: 'todo', itemIds: ['a'] },
      { areaId: 'done', itemIds: ['c', 'a-copy'] },
    ],
  };
  for (const relocated of [false, true]) {
    const { areas, calls, registry } = harness({
      todo: [{ id: 'a' }],
      done: [{ id: 'c' }],
      third: [],
    });
    areas.todo!.binding.copyItem = () => ({ id: 'a-copy' });
    const transaction = new ControlledTransaction(registry, () => undefined);
    transaction.prepareCopy('todo', copyContext);
    transaction.apply(copyChange);
    areas.todo!.items = [...areas.todo!.items, { id: 'n' }];
    if (relocated) {
      areas.third!.items = [areas.done!.items[1]!];
      areas.done!.items = [areas.done!.items[0]!];
    }
    calls.length = 0;

    transaction.rollback();

    assert.deepEqual(calls, ['todo:a,n', 'done:c']);
    assert.deepEqual(idsOf(areas.third!.items), relocated ? ['a-copy'] : []);
  }
});

test('an application deletion of a transferred item falls back to its original snapshot', () => {
  const { areas, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  const original = areas.todo!.items[1];
  transaction.apply(singleTransfer());
  areas.done!.items = [areas.done!.items[0]!, { id: 'e' }];

  transaction.rollback();

  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
  assert.equal(areas.todo!.items[1], original);
  assert.deepEqual(idsOf(areas.done!.items), ['c', 'e']);
});

interface TreeNode {
  id: string;
  title?: string;
  children: readonly TreeNode[];
}

test('nested tree rollback keeps the moved subtree edits and later sibling additions', () => {
  const tree = createSortableTree<TreeNode>({
    rootAreaId: 'root',
    getNodeId: (node) => node.id,
    getChildren: (node) => node.children,
    withChildren: (node, children) => ({ ...node, children }),
    getChildrenAreaId: (node) => `children-${node.id}`,
  });
  const state = {
    nodes: [
      { id: 'p', children: [{ id: 'a', children: [] }, { id: 'b', children: [{ id: 'b1', children: [] }] }] },
      { id: 'q', children: [{ id: 'c', children: [] }] },
    ] as readonly TreeNode[],
  };
  const registry = new BindingRegistry<TreeNode>();
  for (const areaId of ['children-p', 'children-q']) {
    const getItems = () => tree.getAreas(state.nodes).find((area) => area.areaId === areaId)?.items ?? [];
    registry.register({
      ...renderedArea(areaId, 'tasks', [...getItems()]),
      getItems,
      setItems: (items) => { state.nodes = tree.updateArea(state.nodes, areaId, items); },
    });
  }
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply({
    operation: 'transfer',
    itemId: 'b',
    source: { areaId: 'children-p', index: 1 },
    destination: { areaId: 'children-q', index: 1 },
    orders: [
      { areaId: 'children-p', itemIds: ['a'] },
      { areaId: 'children-q', itemIds: ['c', 'b'] },
    ],
  });
  state.nodes = tree.updateArea(state.nodes, 'children-q', [
    { id: 'c', children: [] },
    { id: 'b', title: 'edited', children: [{ id: 'b1', children: [] }, { id: 'b2', children: [] }] },
  ]);
  // updateArea intentionally preserves existing children when changing a parent
  // item. Use the child area's public update path for an actual subtree edit.
  state.nodes = tree.updateArea(state.nodes, 'children-b', [{ id: 'b1', children: [] }, { id: 'b2', children: [] }]);
  state.nodes = tree.updateArea(state.nodes, 'children-p', [{ id: 'a', children: [] }, { id: 'n', children: [] }]);
  assert.deepEqual(tree.getAreas(state.nodes).find((area) => area.areaId === 'children-b')?.items.map((node) => node.id),
    ['b1', 'b2']);

  transaction.rollback();

  const areas = tree.getAreas(state.nodes);
  const find = (areaId: string) => areas.find((area) => area.areaId === areaId)?.items ?? [];
  assert.deepEqual(find('children-p').map((node) => node.id), ['a', 'b', 'n']);
  assert.equal(find('children-p')[1]!.title, 'edited');
  assert.deepEqual(find('children-b').map((node) => node.id), ['b1', 'b2']);
  assert.deepEqual(find('children-q').map((node) => node.id), ['c']);
});

test('finish, destroy and a repeated rollback leave later state untouched', () => {
  for (const end of ['finish', 'destroy', 'rollback'] as const) {
    const { areas, calls, registry } = harness({
      todo: [{ id: 'a' }, { id: 'b' }],
      done: [{ id: 'c' }],
    });
    const transaction = new ControlledTransaction(registry, () => undefined);
    transaction.apply(singleTransfer());
    transaction[end]();
    calls.length = 0;
    const todo = areas.todo!.items;
    const done = areas.done!.items;

    transaction.rollback();

    assert.deepEqual(calls, []);
    assert.equal(areas.todo!.items, todo);
    assert.equal(areas.done!.items, done);
  }
});

test('rollback never writes a stale source after destination setter replaces it', () => {
  let replace = false;
  const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] }, {
    onSet: (areaId) => {
      if (!replace || areaId !== 'done') return;
      replace = false;
      state.registry.unregister('todo');
      state.registry.register({
        ...renderedArea('todo', 'tasks', [{ id: 'a' }, { id: 'n' }]),
        getItems: () => [{ id: 'a' }, { id: 'n' }],
        setItems: () => { throw new Error('replacement must not be written'); },
      });
    },
  });
  const t = new ControlledTransaction(state.registry, () => undefined);
  t.apply(singleTransfer());
  replace = true;
  state.calls.length = 0;
  assert.throws(() => t.rollback());
  assert.deepEqual(state.calls, ['done:c']);
  assert.deepEqual(idsOf(state.registry.get('todo')!.getItems()), ['a', 'n']);
});

test('postwrite detached collision blocks only that moved id and restores the other', () => {
  let relocate = false;
  const state = harness({todo: [{id:'a'}, {id:'b1'}, {id:'b2'}], done: [{id:'c'}]}, {
    onSet: (areaId) => {
      if (!relocate || areaId !== 'done') return;
      relocate = false;
      state.areas.done!.items = [{id:'c'}, {id:'b2', title:'detached'}];
      state.areas.todo!.items = [{id:'a'}, {id:'b2', title:'current'}];
      state.registry.unregister('done');
      state.registry.register({...renderedArea('done','tasks',[{id:'c'}])});
    },
  });
  const t = new ControlledTransaction(state.registry, () => undefined);
  t.apply(transfer(['b1','b2'], [{areaId:'todo',itemIds:['a']}, {areaId:'done',itemIds:['c','b1','b2']}]));
  relocate = true;
  assert.throws(() => t.rollback(), hasCode('DUPLICATE_ITEM_ID'));
  assert.deepEqual(idsOf(state.areas.todo!.items), ['a','b1','b2']);
  assert.equal(state.areas.todo!.items[2]!.title, 'current');
});

test('copy externally relocated into the original source is not removed by rollback', () => {
  const { areas, registry } = harness({todo: [{id:'a'}], done: [{id:'c'}]});
  areas.todo!.binding.copyItem = () => ({id:'a-copy'});
  const t = new ControlledTransaction(registry, () => undefined);
  const source = {areaId:'todo', index:0}, destination = {areaId:'done', index:1};
  t.prepareCopy('todo', {itemId:'a', source, destination, pointer: {type:'mouse', clientX:0, clientY:0, deltaX:0, deltaY:0, altKey:false, ctrlKey:false, metaKey:false, shiftKey:false}});
  t.apply({operation:'copy', sourceItemId:'a', itemId:'a-copy', source, destination,
    orders:[{areaId:'todo',itemIds:['a']},{areaId:'done',itemIds:['c','a-copy']}]});
  areas.todo!.items = [...areas.todo!.items, areas.done!.items[1]!];
  areas.done!.items = [areas.done!.items[0]!];
  t.rollback();
  assert.deepEqual(idsOf(areas.todo!.items), ['a','a-copy']);
  assert.deepEqual(idsOf(areas.done!.items), ['c']);
});

test('preflight detects replaced original source before removing moved item from destination', () => {
  const { areas, calls, registry } = harness({todo:[{id:'a'},{id:'b'}], done:[{id:'c'}]});
  const t = new ControlledTransaction(registry, () => undefined);
  t.apply(singleTransfer());
  registry.unregister('todo');
  registry.register({...renderedArea('todo','tasks',[{id:'a'},{id:'n'}])});
  calls.length = 0;
  assert.throws(() => t.rollback());
  assert.deepEqual(calls, []);
  assert.deepEqual(idsOf(areas.done!.items), ['c','b']);
  assert.deepEqual(idsOf(registry.get('todo')!.getItems()), ['a','n']);
});

test('reorder rollback does not resurrect a moved item the application deleted', () => {
  const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply({
    operation: 'reorder',
    itemId: 'c',
    source: { areaId: 'todo', index: 2 },
    destination: { areaId: 'todo', index: 0 },
    orders: [{ areaId: 'todo', itemIds: ['c', 'a', 'b'] }],
  });
  areas.todo!.items = areas.todo!.items.filter((item) => item.id !== 'c');
  calls.length = 0;

  transaction.rollback();

  assert.deepEqual(calls, ['todo:a,b']);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
});

test('the apply callback error wins over a rollback that refuses a replaced source', () => {
  const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const replacement = [{ id: 'a' }, { id: 'n' }];
  const transaction = new ControlledTransaction(state.registry, () => {
    state.registry.unregister('todo');
    state.registry.register({
      ...renderedArea('todo', 'tasks', replacement),
      getItems: () => replacement,
      setItems: () => { throw new Error('replacement must not be written'); },
    });
    throw new Error('root callback failed');
  });

  assert.throws(() => transaction.apply(singleTransfer()), /root callback failed/);
  assert.deepEqual(state.calls, ['todo:a', 'done:c,b']);
  assert.deepEqual(idsOf(state.registry.get('todo')!.getItems()), ['a', 'n']);
});

test('an emptied destination that unregisters returns the latest moved object', () => {
  const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [] }, {
    onSet: (areaId, items) => {
      if (areaId === 'done' && items.length === 0) state.registry.unregister('done');
    },
  });
  const transaction = new ControlledTransaction(state.registry, () => undefined);
  transaction.apply(transfer(['b'], [
    { areaId: 'todo', itemIds: ['a'] },
    { areaId: 'done', itemIds: ['b'] },
  ]));
  const edited = { id: 'b', title: 'edited' };
  state.areas.done!.items = [edited];

  transaction.rollback();

  assert.deepEqual(idsOf(state.areas.todo!.items), ['a', 'b']);
  assert.equal(state.areas.todo!.items[1], edited);
  assert.deepEqual(state.areas.done!.items, []);
});

test('externally restored item in replaced original source is not overwritten by stale setter', () => {
  const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  const staleSource = areas.todo!.items;
  const oldSetter = areas.todo!.binding.setItems;
  areas.todo!.binding.getItems = () => staleSource;
  areas.done!.items = [{ id: 'c' }];
  areas.todo!.items = [{ id: 'a' }, { id: 'b' }, { id: 'n' }];
  registry.unregister('todo');
  registry.register({ ...renderedArea('todo', 'tasks', areas.todo!.items),
    getItems: () => areas.todo!.items, setItems: oldSetter });
  calls.length = 0;
  try { transaction.rollback(); } catch (err) { assert.ok(hasCode('INVALID_OPTION')(err)); }
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b', 'n']);
});

// Registration-history guard (rollback fail-closed). Apply behavior is unchanged.

const itemsOf = (...ids: string[]): Item[] => ids.map((id) => ({ id }));

/** Captures any thrown value, including `null` and `undefined`. */
function thrownBy(action: () => void): { value: unknown } | null {
  try {
    action();
  } catch (value) {
    return { value };
  }
  return null;
}

test('a pending source revived and detached inside a rollback read is not overwritten', () => {
  const registry = new BindingRegistry<Item>();
  let todo: readonly Item[] = itemsOf('a', 'b');
  let done: readonly Item[] = itemsOf('c');
  let armed = false;
  let fired = false;
  const calls: string[] = [];
  registry.register({
    ...renderedArea('todo', 'tasks', todo),
    getItems: () => todo,
    getItemId: (item) => {
      if (armed && !fired) {
        fired = true;
        assert.equal(registry.get('todo'), undefined);
        todo = itemsOf('a', 'b', 'n');
        const stop = registry.register({
          ...renderedArea('todo', 'tasks', todo),
          getItems: () => todo,
          setItems: (next) => { todo = [...next]; },
        });
        stop();
      }
      return item.id;
    },
    setItems: (next) => { calls.push(`todo:${idsOf(next).join(',')}`); todo = [...next]; },
  });
  registry.register({
    ...renderedArea('done', 'tasks', done),
    getItems: () => done,
    setItems: (next) => {
      calls.push(`done:${idsOf(next).join(',')}`);
      done = [...next];
      if (calls.length === 1) armed = true;
    },
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  registry.unregister('todo');
  done = itemsOf('c');
  calls.length = 0;

  const failure = thrownBy(() => transaction.rollback());

  assert.equal(fired, true);
  assert.ok(failure !== null && hasCode('INVALID_OPTION')(failure.value));
  assert.deepEqual(calls, ['done:c']);
  assert.deepEqual(idsOf(todo), ['a', 'b', 'n']);
  assert.equal(registry.get('todo'), undefined);
});

test('a pending source revived and detached by an earlier rollback setter is not overwritten', () => {
  const registry = new BindingRegistry<Item>();
  let todo: readonly Item[] = itemsOf('a', 'b');
  let done: readonly Item[] = itemsOf('c');
  let stale = todo;
  let rollingBack = false;
  let fired = false;
  const calls: string[] = [];
  registry.register({
    ...renderedArea('todo', 'tasks', todo),
    getItems: () => (rollingBack ? stale : todo),
    setItems: (next) => { calls.push(`todo:${idsOf(next).join(',')}`); todo = [...next]; },
  });
  registry.register({
    ...renderedArea('done', 'tasks', done),
    getItems: () => done,
    setItems: (next) => {
      calls.push(`done:${idsOf(next).join(',')}`);
      done = [...next];
      if (rollingBack && !fired) {
        fired = true;
        todo = itemsOf('a', 'b', 'n');
        const stop = registry.register({
          ...renderedArea('todo', 'tasks', todo),
          getItems: () => todo,
          setItems: (items) => { todo = [...items]; },
        });
        stop();
      }
    },
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  stale = todo;
  registry.unregister('todo');
  calls.length = 0;
  rollingBack = true;

  const failure = thrownBy(() => transaction.rollback());

  assert.equal(fired, true);
  assert.ok(failure !== null && hasCode('INVALID_OPTION')(failure.value));
  assert.deepEqual(calls, ['done:c']);
  assert.deepEqual(idsOf(todo), ['a', 'b', 'n']);
  assert.equal(registry.get('todo'), undefined);
});

test('a source revived and detached between apply and rollback rejects before any setter', () => {
  const registry = new BindingRegistry<Item>();
  let todo: readonly Item[] = itemsOf('a', 'b');
  let done: readonly Item[] = itemsOf('c');
  let stale = todo;
  let rollingBack = false;
  const calls: string[] = [];
  registry.register({
    ...renderedArea('todo', 'tasks', todo),
    getItems: () => (rollingBack ? stale : todo),
    setItems: (next) => { calls.push(`todo:${idsOf(next).join(',')}`); todo = [...next]; },
  });
  registry.register({
    ...renderedArea('done', 'tasks', done),
    getItems: () => done,
    setItems: (next) => { calls.push(`done:${idsOf(next).join(',')}`); done = [...next]; },
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  stale = todo;
  registry.unregister('todo');
  calls.length = 0;
  rollingBack = true;
  todo = itemsOf('a', 'b', 'n');
  done = itemsOf('c');
  const stop = registry.register({
    ...renderedArea('todo', 'tasks', todo),
    getItems: () => todo,
    setItems: (next) => { todo = [...next]; },
  });
  stop();
  assert.equal(registry.get('todo'), undefined);

  const failure = thrownBy(() => transaction.rollback());

  assert.ok(failure !== null && hasCode('INVALID_OPTION')(failure.value));
  assert.deepEqual(calls, []);
  assert.deepEqual(idsOf(todo), ['a', 'b', 'n']);
  assert.deepEqual(idsOf(done), ['c']);
});

test('a destination re-registered during its own removal setter is not a continuous delayed reflection', () => {
  const registry = new BindingRegistry<Item>();
  let todo: readonly Item[] = itemsOf('a', 'b1', 'b2');
  let done: readonly Item[] = itemsOf('c');
  let rollingBack = false;
  const calls: string[] = [];
  registry.register({
    ...renderedArea('todo', 'tasks', todo),
    getItems: () => todo,
    setItems: (next) => { calls.push(`todo:${idsOf(next).join(',')}`); todo = [...next]; },
  });
  const destination: FrameworkAreaBinding<Item> = {
    ...renderedArea('done', 'tasks', done),
    getItems: () => done,
    setItems: (next) => {
      calls.push(`done:${idsOf(next).join(',')}`);
      if (!rollingBack) {
        done = [...next];
        return;
      }
      // Keeps b2 and remounts the same binding object while removing b1.
      done = itemsOf('c', 'b2');
      registry.unregister('done');
      registry.register(destination);
    },
  };
  registry.register(destination);
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(transfer(['b1', 'b2'], [
    { areaId: 'todo', itemIds: ['a'] },
    { areaId: 'done', itemIds: ['c', 'b1', 'b2'] },
  ]));
  rollingBack = true;
  calls.length = 0;

  const failure = thrownBy(() => transaction.rollback());

  assert.ok(failure !== null && hasCode('DUPLICATE_ITEM_ID')(failure.value));
  assert.deepEqual(calls, ['done:c', 'todo:a,b1']);
  assert.deepEqual(idsOf(todo), ['a', 'b1']);
  assert.deepEqual(idsOf(done), ['c', 'b2']);
});

test('an initially replaced affected area without rollback work rejects before any setter', () => {
  const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  // The application already moved b back, then replaced the destination.
  areas.todo!.items = [areas.todo!.items[0]!, areas.done!.items[1]!];
  areas.done!.items = [areas.done!.items[0]!];
  registry.unregister('done');
  registry.register({ ...renderedArea('done', 'tasks', [{ id: 'c' }]) });
  calls.length = 0;

  assert.throws(() => transaction.rollback(), hasCode('INVALID_OPTION'));
  assert.deepEqual(calls, []);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
});

test('the same binding re-registered before rollback rejects before any setter', () => {
  const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  registry.unregister('done');
  registry.register(areas.done!.binding);
  calls.length = 0;

  assert.throws(() => transaction.rollback(), hasCode('INVALID_OPTION'));
  assert.deepEqual(calls, []);
  assert.deepEqual(idsOf(areas.todo!.items), ['a']);
  assert.deepEqual(idsOf(areas.done!.items), ['c', 'b']);
});

test('an already written area remounted during a later observation discards that calculation', () => {
  let rollingBack = false;
  let armed = false;
  let fired = false;
  const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] }, {
    onSet: (areaId) => {
      if (rollingBack && areaId === 'done') armed = true;
    },
  });
  const { areas, calls, registry } = state;
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  areas.todo!.binding.getItems = () => {
    if (armed && !fired) {
      fired = true;
      registry.unregister('done');
      registry.register(areas.done!.binding);
    }
    return areas.todo!.items;
  };
  rollingBack = true;
  calls.length = 0;

  assert.throws(() => transaction.rollback(), hasCode('INVALID_OPTION'));
  assert.equal(fired, true);
  assert.deepEqual(calls, ['done:c']);
  assert.deepEqual(idsOf(areas.todo!.items), ['a']);
});

test('stale cleanup, failed registration and unrelated areas do not block rollback', () => {
  const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  registry.unregister('todo');
  const staleCleanup = registry.register(areas.todo!.binding);
  registry.unregister('todo');
  registry.register(areas.todo!.binding);
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  staleCleanup();
  assert.equal(registry.get('todo'), areas.todo!.binding);
  assert.throws(
    () => registry.register({ ...renderedArea('todo', 'tasks', []) }),
    hasCode('DUPLICATE_AREA_ID'),
  );
  registry.register({ ...renderedArea('archive', 'tasks', []) })();
  const read = areas.todo!.binding.getItems;
  let unrelated = false;
  areas.todo!.binding.getItems = () => {
    if (calls.length > 0 && !unrelated) {
      unrelated = true;
      registry.register({ ...renderedArea('archive', 'tasks', []) })();
    }
    return read();
  };
  calls.length = 0;

  transaction.rollback();

  assert.equal(unrelated, true);
  assert.deepEqual(calls, ['done:c', 'todo:a,b']);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
});

test('a purely detached source without re-registration is still restored', () => {
  const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  registry.unregister('todo');
  calls.length = 0;

  transaction.rollback();

  assert.deepEqual(calls, ['done:c', 'todo:a,b']);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
});

test('a valid last setter that remounts itself reports no error', () => {
  let rollingBack = false;
  const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] }, {
    onSet: (areaId) => {
      if (!rollingBack || areaId !== 'todo') return;
      state.registry.unregister('todo');
      state.registry.register(state.areas.todo!.binding);
    },
  });
  const transaction = new ControlledTransaction(state.registry, () => undefined);
  transaction.apply(singleTransfer());
  rollingBack = true;
  state.calls.length = 0;

  transaction.rollback();

  assert.deepEqual(state.calls, ['done:c', 'todo:a,b']);
  assert.equal(state.registry.get('todo'), state.areas.todo!.binding);
  assert.deepEqual(idsOf(state.areas.done!.items), ['c']);
});

test('a first thrown null or undefined rollback setter error wins', () => {
  for (const value of [undefined, null]) {
    let rollingBack = false;
    const state = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] }, {
      onSet: (areaId) => {
        if (!rollingBack) return;
        if (areaId === 'done') throw value;
        throw new Error('later restore failed');
      },
    });
    const transaction = new ControlledTransaction(state.registry, () => undefined);
    transaction.apply(singleTransfer());
    rollingBack = true;
    state.calls.length = 0;

    const failure = thrownBy(() => transaction.rollback());

    assert.ok(failure !== null);
    assert.equal(failure.value, value);
    assert.deepEqual(state.calls, ['done:c', 'todo:a,b']);
  }
});

test('rollback watches are released by every transaction exit and survive a failed apply', () => {
  const ends = ['finish', 'destroy', 'rollback', 'failed rollback', 'replaced'] as const;
  for (const end of ends) {
    const { registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
    const transaction = new ControlledTransaction(registry, () => undefined);
    assert.equal(registry.activeWatchCount, 0);
    transaction.apply(singleTransfer());
    assert.equal(registry.activeWatchCount, 1);
    if (end === 'failed rollback') {
      registry.unregister('todo');
      registry.register({ ...renderedArea('todo', 'tasks', [{ id: 'a' }]) });
      assert.throws(() => transaction.rollback(), hasCode('INVALID_OPTION'));
    } else if (end === 'replaced') {
      transaction.apply({
        operation: 'reorder',
        itemId: 'b',
        source: { areaId: 'done', index: 1 },
        destination: { areaId: 'done', index: 0 },
        orders: [{ areaId: 'done', itemIds: ['b', 'c'] }],
      });
      assert.equal(registry.activeWatchCount, 1);
      transaction.finish();
    } else {
      transaction[end]();
    }
    assert.equal(registry.activeWatchCount, 0, end);
  }

  const { areas, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  assert.throws(() => transaction.apply(transfer(['a'], [
    { areaId: 'todo', itemIds: [] },
    { areaId: 'missing', itemIds: ['a'] },
  ])), hasCode('INVALID_OPTION'));
  assert.equal(registry.activeWatchCount, 1);
  transaction.rollback();
  assert.equal(registry.activeWatchCount, 0);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);

  const failing = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const rejected = new ControlledTransaction(failing.registry, () => {
    throw new Error('root callback failed');
  });
  assert.throws(() => rejected.apply(singleTransfer()), /root callback failed/);
  assert.equal(failing.registry.activeWatchCount, 0);
});

test('separate transactions track registration history independently', () => {
  const { areas, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
    x: [{ id: 'x1' }, { id: 'x2' }],
  });
  const first = new ControlledTransaction(registry, () => undefined);
  const second = new ControlledTransaction(registry, () => undefined);
  first.apply(singleTransfer());
  second.apply({
    operation: 'reorder',
    itemId: 'x2',
    source: { areaId: 'x', index: 1 },
    destination: { areaId: 'x', index: 0 },
    orders: [{ areaId: 'x', itemIds: ['x2', 'x1'] }],
  });
  assert.equal(registry.activeWatchCount, 2);
  registry.unregister('x');
  registry.register(areas.x!.binding);

  first.rollback();
  assert.throws(() => second.rollback(), hasCode('INVALID_OPTION'));

  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
  assert.deepEqual(idsOf(areas.x!.items), ['x2', 'x1']);
  assert.equal(registry.activeWatchCount, 0);
});

const reorderX = (): SortableChange => ({
  operation: 'reorder',
  itemId: 'x2',
  source: { areaId: 'x', index: 1 },
  destination: { areaId: 'x', index: 0 },
  orders: [{ areaId: 'x', itemIds: ['x2', 'x1'] }],
});

test('a throwing change accessor releases the pending watch and keeps the previous plan', () => {
  const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const transaction = new ControlledTransaction(registry, () => undefined);
  transaction.apply(singleTransfer());
  assert.equal(registry.activeWatchCount, 1);
  const error = new Error('synthetic destination getter');
  const change = Object.defineProperty({
    operation: 'reorder',
    itemId: 'b',
    source: { areaId: 'done', index: 1 },
    orders: [{ areaId: 'done', itemIds: ['b', 'c'] }],
  }, 'destination', { enumerable: true, get: () => { throw error; } }) as unknown as SortableChange;
  calls.length = 0;

  assert.throws(() => transaction.apply(change), (thrown) => thrown === error);

  assert.deepEqual(calls, []);
  assert.equal(registry.activeWatchCount, 1);
  transaction.rollback();
  assert.deepEqual(calls, ['done:c', 'todo:a,b']);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
  assert.equal(registry.activeWatchCount, 0);

  // Exact reviewer reproduction: no previous plan, then finish.
  const fresh = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
  const freshTransaction = new ControlledTransaction(fresh.registry, () => undefined);
  const accessor = Object.defineProperty({ ...singleTransfer() }, 'destination', {
    enumerable: true,
    get: () => { throw error; },
  }) as SortableChange;
  assert.throws(() => freshTransaction.apply(accessor), (thrown) => thrown === error);
  freshTransaction.finish();
  assert.deepEqual(fresh.calls, []);
  assert.equal(fresh.registry.activeWatchCount, 0);
});

test('destroy from a snapshot getter releases the pending watch and blocks publication', () => {
  for (const end of ['destroy', 'finish'] as const) {
    const { areas, calls, registry } = harness({ todo: [{ id: 'a' }, { id: 'b' }], done: [{ id: 'c' }] });
    const transaction = new ControlledTransaction(registry, () => undefined);
    const read = areas.todo!.binding.getItems;
    let ended = false;
    areas.todo!.binding.getItems = () => {
      if (!ended) {
        ended = true;
        transaction[end]();
        assert.equal(registry.activeWatchCount, 0, end);
      }
      return read();
    };

    assert.throws(() => transaction.apply(singleTransfer()), hasCode('INVALID_OPTION'));

    assert.equal(ended, true);
    assert.deepEqual(calls, [], end);
    assert.equal(registry.activeWatchCount, 0, end);
    transaction.rollback();
    assert.deepEqual(calls, [], end);
    assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
    assert.deepEqual(idsOf(areas.done!.items), ['c']);
  }
});

test('a stale pending apply never replaces a newer reentrant plan', () => {
  const { areas, calls, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
    x: [{ id: 'x1' }, { id: 'x2' }],
  });
  const transaction = new ControlledTransaction(registry, () => undefined);
  const read = areas.todo!.binding.getItems;
  let reentered = false;
  areas.todo!.binding.getItems = () => {
    if (!reentered) {
      reentered = true;
      transaction.destroy();
      transaction.apply(reorderX());
    }
    return read();
  };

  assert.throws(() => transaction.apply(singleTransfer()), hasCode('INVALID_OPTION'));

  assert.deepEqual(calls, ['x:x2,x1']);
  assert.equal(registry.activeWatchCount, 1);
  calls.length = 0;
  transaction.rollback();
  assert.deepEqual(calls, ['x:x1,x2']);
  assert.deepEqual(idsOf(areas.todo!.items), ['a', 'b']);
  assert.deepEqual(idsOf(areas.done!.items), ['c']);
  assert.equal(registry.activeWatchCount, 0);
});

test('an independent transaction applied from a snapshot getter keeps its own watch', () => {
  const { areas, registry } = harness({
    todo: [{ id: 'a' }, { id: 'b' }],
    done: [{ id: 'c' }],
    x: [{ id: 'x1' }, { id: 'x2' }],
  });
  const first = new ControlledTransaction(registry, () => undefined);
  const second = new ControlledTransaction(registry, () => undefined);
  const read = areas.todo!.binding.getItems;
  let reentered = false;
  areas.todo!.binding.getItems = () => {
    if (!reentered) {
      reentered = true;
      second.apply(reorderX());
    }
    return read();
  };

  first.apply(singleTransfer());

  assert.equal(registry.activeWatchCount, 2);
  first.finish();
  assert.equal(registry.activeWatchCount, 1);
  second.rollback();
  assert.deepEqual(idsOf(areas.x!.items), ['x1', 'x2']);
  assert.deepEqual(idsOf(areas.done!.items), ['c', 'b']);
  assert.equal(registry.activeWatchCount, 0);
});
