# Lifecycle and Errors

Scope callbacks expose the drag lifecycle without transferring state ownership
to the library.

## Complete example

```tsx
import { useState } from 'react';
import { SortableArea, SortableRoot } from 'comins-sortable/react';

type Item = { id: string; label: string; locked?: boolean };

export function LifecycleExample() {
  const [items, setItems] = useState<Item[]>([
    { id: 'task-1', label: 'Plan' },
    { id: 'task-2', label: 'Build' },
  ]);

  return (
    <SortableRoot<Item>
      onBeforeDragStart={(context) => {
        const item = items.find(({ id }) => id === context.itemId);
        return item?.locked !== true;
      }}
      onDragStart={(context) => console.info('start', context)}
      onDrag={(context) => console.info('drag', context)}
      onInsertDragArea={(event) => {
        console.info('destination', event.destination);
      }}
      onChange={(change) => console.info('change', change)}
      onAfterDrag={(result) => {
        console.info('complete', result.status, result.reason);
      }}
      onError={(error) => console.error('sortable error', error)}
    >
      <SortableArea
        areaId="tasks"
        items={items}
        itemKey="id"
        onItemsChange={(next) => setItems([...next])}
      >
        {(item) => <div>{item.label}</div>}
      </SortableArea>
    </SortableRoot>
  );
}
```

Returning `false` from `onBeforeDragStart` abandons pending activation without
starting an after-drag lifecycle. After activation, cleanup and rollback occur
before `onAfterDrag`. The result status is `dropped`, `cancelled`, or
`rejected`; its reason distinguishes drop, outside, pointer cancellation,
Escape, blur, disabled state, rejection, nested cycle, unmount, stale commit,
destroy, and callback error.

`onError` is the application error boundary and also receives structural Core
failures before a consumer callback is reached. Set it in the `createSortable`
options for Vanilla, the `onError` prop of `SortableRoot` for React, the
`:on-error` prop of `SortableRoot` for Vue (not an `@error` event), and the
`createSortableScope` options for Svelte. Without a handler, the Core platform
reporter reports the error.

Destroy every owned scope or adapter instance. Destruction is idempotent,
cancels active work, releases pointer capture, frames, listeners, animations,
placeholders, and retained rollback state.

Do not treat `onChange` as proof of success. A successful controlled render and
`onAfterDrag({ status: 'dropped' })` close the transaction.

## Capture-loss regression coverage (since 0.1.6)

The sensor also listens on the document. Releasing pointer capture alone is
not a `pointer-cancel` result: subsequent document pointerup or cancellation
still terminates the active gesture and clears feedback. Version 0.1.6 added real-browser regression coverage for this existing behavior across all
four adapters; it does not add a new after-drag reason or lifecycle callback.

## Long-lived scopes and memory (0.1.7)

Completed sessions no longer accumulate a state history; disposed Core/Vanilla area handles release their captured references. Cleanup continues after synchronous errors and remains idempotent. Call every owned disposer and release resources created by custom renderers. Safari Inspector/Reader can retain DOM during profiling; object ownership and recovery must be checked separately from heap totals. See [Safari findings and limits](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.7-local-validation.md).

## Changes in 0.1.8

Cancelling or destroying inside `pull` abandons pending activation without an
after-drag callback. Inside `accept`, the active drag ends once and clears all
feedback. Vanilla rollback preserves owner-deleted items as deleted, including
the dragged source, and does not reclaim snapshot items (including the dragged source) moved
outside the affected areas. Feedback restores the source only while it remains
in its original parent or the current placeholder destination. Owner-added items are preserved.

## Clicks after a drag (since 0.1.10)

A browser can send a `click` when the pointer is released after a drag. Since
0.1.10, sortable areas stop that click before it reaches items, so a drag does not open a
link item or run an item click handler. This also applies when the item is
dropped in its original position or the drag was cancelled with Escape.

Presses that do not start a drag, the next click, keyboard clicks and
`element.click()` are unaffected. The click is stopped at the area element, so
capture listeners above it can still receive it. React runs `onClickCapture` from
its root, so those handlers still run even when they are on an item. Use `onClick`
for item actions.

If your application sets a flag in `onDragStart` to ignore that click and resets
it only in an item click handler, also reset the flag on the next `pointerdown`.
The click no longer reaches the item, so the next ordinary click would be ignored
instead. Do not apply the flag to clicks whose `event.detail` is `0`: keyboard clicks
and `element.click()` can come without a `pointerdown`.
