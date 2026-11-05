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

`onError` is the application error boundary. React and Vue report structural
Core failures there even when a consumer callback was not reached. Svelte uses
the supplied scope handler and otherwise reports through the Core platform.

Destroy every owned scope or adapter instance. Destruction is idempotent,
cancels active work, releases pointer capture, frames, listeners, animations,
placeholders, and retained rollback state.

Do not treat `onChange` as proof of success. A successful controlled render and
`onAfterDrag({ status: 'dropped' })` close the transaction.

## Synchronous callbacks and reentrant cancellation (1.0.0)

Lifecycle callbacks, controlled item setters and copy factories run
synchronously; the transaction does not await returned Promises. Commit the
controlled state through the adapter's normal update/render lifecycle.

If a controlled transfer setter synchronously cancels or destroys its owning
scope, rollback and termination invalidate that transaction. Its old apply loop
stops before invoking remaining transfer setters or the root change callback.
Rollback may invoke item setters to restore their original arrays. A copy
factory that synchronously cancels its drag cannot restore stale prepared-copy
state or commit the terminated drag; the next copy can start normally.

Consumers continue to own their arrays, rendered elements and custom renderer
resources. This correction adds no public callback, error code or termination
reason. It does not make asynchronous application work part of the transaction.

## Capture-loss regression coverage (since 0.1.6)

The sensor also listens on the document. Releasing pointer capture alone is
not a `pointer-cancel` result: subsequent document pointerup or cancellation
still terminates the active gesture and clears feedback. Version 0.1.6 added real-browser regression coverage for this existing behavior across all
four adapters; it does not add a new after-drag reason or lifecycle callback.

## Long-lived scopes and memory (0.1.7)

Completed sessions no longer accumulate a state history; disposed Core/Vanilla area handles release their captured references. Cleanup continues after synchronous errors and remains idempotent. Call every owned disposer and release resources created by custom renderers. Safari Inspector/Reader can retain DOM during profiling; object ownership and recovery must be checked separately from heap totals. See [Safari findings and limits](../verification/0.1.7-local-validation.md).
