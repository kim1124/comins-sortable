# Nested Lists and Tree

Nested areas declare their parent item so collision can reject a move from a
parent into its own descendant.

`createSortableTree` is the framework-neutral adapter for one immutable tree
value. It does not render components or own state.

## Complete example

```ts
import { createSortableTree } from 'comins-sortable/core';
import type { FrameworkSortableChange } from 'comins-sortable/core';

export type Node = {
  id: string;
  label: string;
  children: readonly Node[];
};

const tree = createSortableTree<Node>({
  rootAreaId: 'root',
  getNodeId: (node) => node.id,
  getChildren: (node) => node.children,
  withChildren: (node, children) => ({ ...node, children }),
  getChildrenAreaId: (node) => `children-${node.id}`,
});

export const initialNodes: readonly Node[] = [
  {
    id: 'planning',
    label: 'Planning',
    children: [{ id: 'scope', label: 'Define scope', children: [] }],
  },
  { id: 'delivery', label: 'Delivery', children: [] },
];

export function getTreeAreas(nodes: readonly Node[]) {
  return tree.getAreas(nodes);
}

export function updateTreeArea(
  nodes: readonly Node[],
  areaId: string,
  nextItems: readonly Node[],
) {
  return tree.updateArea(nodes, areaId, nextItems);
}

export function applyTreeChange(
  nodes: readonly Node[],
  change: FrameworkSortableChange<Node>,
) {
  return tree.applyChange(nodes, change);
}
```

Render every result from `getTreeAreas(nodes)` as a framework Area. Pass its
`areaId`, `items`, and optional `parent` without changing them.

`getAreas` returns area descriptors; it does not construct nested DOM. Render
child areas inside their corresponding parent item when a hierarchical view is
required. A flat rendering of those descriptors is not a recursive tree view.

When one tree owns several areas, apply every drop change at once with
`applyTreeChange` from the example, including reorders within an area.

- Call it in `onChange` of `SortableRoot` in React, `@change` of `SortableRoot`
  in Vue, or `onChange` of the shared scope in Svelte.
- Leave the tree unchanged in `onItemsChange` in React and Svelte. In Vue, pass
  only `:model-value` to each area instead of `v-model`.
- Adapters restore earlier values through the per-area setters, so the
  application restores the tree itself with this approach. Keep both the tree
  from immediately before applying the change and the tree you applied. When the
  `onAfterDrag` `status` is not `dropped` and the current tree is still the one
  you applied, return to the earlier tree. If the tree has changed for another
  reason, undo only the move instead of overwriting it. Clear the saved values
  after handling the result.
- Finish work that can fail before applying the state. Vue can handle an error
  thrown by `@change` itself, so a drop can end as `dropped` even when an error
  occurs after the state was applied.

Use `updateArea` to change the direct items of one area independently of a drop.
Pass the latest tree, not the value from a previous render. Nodes already in the
tree keep their current descendants regardless of the value passed. In React, write
`setNodes((current) => updateTreeArea(current, areaId, nextItems))`.

Splitting a cross-area move into `updateArea` calls for the source and the
destination can cause these problems:

- If the moved item carries stale descendants, they return to the tree.
- Updating the destination while the source still holds the same ID fails with
  `DUPLICATE_ITEM_ID`.
- Through 0.1.8, a rollback restored the source first. The same error occurred and
  the moved item and its descendants could disappear from the tree. Since 0.1.9,
  the destination is restored first.
- Through 0.1.10, if the application changed those areas, their parents, or the moved
  item's descendants before the rollback, that change or the moved item can be lost.

Since 0.1.11, a rollback through the per-area setters undoes only the items
that the drag moved:

- Items that were not moved keep their current objects and order, including items
  that the application added, removed, or renamed after the change was applied.
- A moved item returns with its current object, so its edits and current
  descendants are kept. A transferred item returns next to its nearest surviving
  original neighbor in the source area, destination first. A reordered or swapped
  item returns next to its nearest surviving original neighbor in its own area. A
  copy is removed only while it is still in its destination.
- A moved item that the application put in another registered area stays there. A
  reordered item that the application deleted stays deleted. A transferred item that
  the application deleted from every area returns to its source with its value from
  before the drag.
- Each affected area setter is still called once. If an area or an item ID cannot be
  read before the first write, or a replaced area and the current area hold the same
  moved ID, no setter is called and rollback throws. A read failure between setters
  stops the remaining writes. If an earlier rollback setter moves an item into
  another registered area, or a detached area still holds it, that item is not
  inserted again; the other items are restored and rollback throws `SortableError`
  with code `DUPLICATE_ITEM_ID`. An error from the drop change itself takes
  precedence.
- If any affected area has been replaced or re-registered before rollback writes,
  no setter is called. Later replacement or re-registration of a pending area, or
  a registration change during an observation, stops the remaining writes. The
  guard reports `SortableError` with code `INVALID_OPTION` unless a preceding error
  takes priority. Earlier writes stay as they are: rollback is not atomic.
- A copy is removed only from the destination area it was dropped into. A copy that
  the application moved to another area, including the original source, stays there.
- Limit: moved IDs are tracked only in the affected areas and the registered areas
  of their groups. The same ID in another group does not block rollback, and an item
  moved outside the affected groups is not tracked.
- Limit: when the continuously registered destination setter queues its update, the moved item is restored
  to the source while the destination still shows it until the next render. If the
  destination ignores that update, the item appears in both areas. Values that a
  queued setter has not committed yet are not preserved.

Unknown areas, duplicate node or area IDs, and cycles
fail without mutating the input. Cyclic area updates throw
`SortableError` with code `INVALID_OPTION`.

## What the Playground examples demonstrate

- **Nested lists** in React, Vue, and Svelte keep separate root and child arrays. They demonstrate DOM
  nesting, the `parent` relationship, and transfers between lists.
- **Per-list state control** (`nested-controlled`) in React, Vue, and Svelte updates parent and child arrays
  separately. Reverse children changes only the child array, preserving the
  parent order. The initial structure and instructions explain these updates.
- **Per-list DOM updates** is the Vanilla tab of the same `nested-controlled` route.
  It reorders child DOM and calls `refreshArea`; it does not update controlled
  array state. The regular Vanilla nested-list example also operates on DOM.
- **Subtree movement** (`tree`) keeps one recursive `children` value and derives each
  area through `createSortableTree`. The initial three levels are Research →
  Review → Document/Observe, alongside an empty Design folder. Move Review into
  Design to carry both descendants with it. Parent relationships update after
  the move.

In this display, dragging a parent carries its child areas with it, so its own
descendant areas are not drop targets. Moving Research toward its own Review
area therefore does not demonstrate explicit cycle-rejection feedback. Core
rejects a destination with `nested-cycle` when its `parent` chain makes it a
descendant of the dragged item. This includes direct hits and empty areas
within their insertion threshold. Observing that rejection requires a
logical descendant area that remains separately exposed during the drag.

In React, Vue, and Svelte, per-list state control and subtree movement are both controlled and use the
same Core sorting engine. Both reject cycles. The distinction is updating
individual list arrays versus managing parent changes and subtree preservation
in one tree. The structure diagram summarizes the initial state; the actual
card layout shows the current state after a move.

The refreshed [Playground GIF](../playground-preview.md) demonstrates both the
independent child-array update and Review moving with its descendants.

Playground:

- <http://127.0.0.1:4003/examples/nested/react>
- <http://127.0.0.1:4003/examples/nested-controlled/react>
- <http://127.0.0.1:4003/examples/functional-third-party/react>
- <http://127.0.0.1:4003/examples/tree/react>
