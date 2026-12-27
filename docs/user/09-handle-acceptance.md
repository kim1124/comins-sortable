# Handle and Acceptance

Use selectors to control activation and callbacks to control destinations.

## Complete example

```tsx
import { useState } from 'react';
import { SortableArea, SortableRoot } from 'comins-sortable/react';

type Item = { id: string; label: string };

export function HandleExample() {
  const [items, setItems] = useState<Item[]>([
    { id: 'task-1', label: 'Plan' },
    { id: 'task-2', label: 'Build' },
  ]);

  return (
    <SortableRoot<Item>>
      <SortableArea
        areaId="tasks"
        items={items}
        itemKey="id"
        handle=".drag-handle"
        ignore="a, input, textarea, select"
        activationDistance={4}
        accept={(context) => context.source.areaId !== 'locked'}
        onItemsChange={(next) => setItems([...next])}
      >
        {(item) => (
          <div>
            <button
              type="button"
              className="drag-handle"
              aria-label={`Drag ${item.label}`}
            >
              ⠿
            </button>
            <span className="card-label">{item.label}</span>
          </div>
        )}
      </SortableArea>
    </SortableRoot>
  );
}
```

```css
.drag-handle {
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
}

.card-label {
  -webkit-user-select: text;
  user-select: text;
}
```

An explicit `handle` takes precedence over `ignore`. Use a real button for an
accessible handle and provide a descriptive label. `activationDistance`
prevents small pointer movement from immediately starting a drag.

For cards with selectable text, start moves only from the handle. Set the body's
`user-select` and `-webkit-user-select` to `text`, and the handle's to `none`.
Apply `touch-action: none` to the handle to preserve default touch behavior in
the body. The Playground uses this pattern by default and suppresses body
selection only during an active drag. Selection becomes available again after
completion or cancellation. With `multiDrag`, use modifier keys with handle
clicks to select items. Input outside the handle or on ignored content does not
change item selection.

Omit `handle` to start dragging anywhere on an item except default ignored
inputs, buttons, links, editable elements, and other ignored targets. A selector
such as `handle=".card-title"` restricts activation to that descendant. The
**Drag start areas** example compares dedicated handle, title, and whole-card
modes. Whole-card mode uses body drags for sorting; returning to handle mode
restores body-text selection. Other examples retain their default handles.

Add the `data-comins-sortable-ignore` attribute to a descendant to prevent drags
from starting there. A custom `ignore` selector replaces all default exclusions,
so include `[data-comins-sortable-ignore]` in it to keep honoring the attribute.
The attribute does not exclude an element that matches `handle` or its descendants.

Version 0.1.4 uses effective editability for the default exclusion:
`contenteditable=""`, `"true"`, `"plaintext-only"`, and inherited editable
content are protected. A `contenteditable="false"` descendant is not excluded
solely because its parent is editable. A custom `ignore` replaces the default
exclusions, and an explicit matching `handle` still takes precedence.

**0.1.7 update:** Core suppresses `selectstart` during an accepted explicit mouse-handle attempt, including the pending activation threshold. Existing selection ranges and ordinary body selection are preserved. The following Safari observation is historical; native title-only coverage remains separate from this fix. See [0.1.7 evidence](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.7-local-validation.md).

**Known Safari limitation (2026-09-22):** In native Safari 26.6.2, the React
Playground title-only mode can leave body text selected after reordering. It
reproduces from a fresh page and is not fixed by switching back to handle mode.
Dedicated handle mode remains the recommended example for selectable body
text. Whole-card mode intentionally uses body drags for sorting. See the
[reproduction and verification scope](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-09-22-final-artifact-safari-validation.md).
This observation does not establish the same failure in every adapter or browser.

A handle confines pointer activation; a labelled button does not add keyboard
sorting. Active-drag text-selection suppression is the Playground's styling and
lifecycle choice, not a global `user-select` rule installed by the package. If
an application needs it, scope it to that widget and release it in `onAfterDrag`
and on unmount.

Core prevents native browser `dragstart` only while processing an accepted mouse
sorting attempt, so an existing text selection cannot steal the gesture. It
does not clear the selection range. After moving a card, users can select just
the value they need and copy it. Body or link input that was not accepted as a
sorting attempt is outside this guard.

`accept(context)` controls a candidate destination. Group `put` controls which
source groups may enter. `disabled` blocks a source or destination area at
runtime and cancels an active owner drag.

Nested areas can use different groups, such as a board that sorts columns and a
card list inside each column. In versions after 0.1.9, an inner area is passed
over when an area around it has the dragged item's group name, its own group name
differs, and its `put` does not take the item. That outer area then handles the
move. If the inner group takes the item, the move is still rejected when that
area is disabled or its `accept` returns `false`. To let a column pass over card
lists, give the lists a different group name instead of rejecting columns in
`accept`.

Once an inner area accepts the item, an area around it whose group does not take
the item no longer blocks the move, and its `accept` is not called. If an outer
group name or `put` blocked moves in nested areas in 0.1.9, put that rule on the
nested areas. An outer area whose group takes the item can still refuse it with
`accept`, and a disabled outer area still blocks the move.

While the pointer is over a rejected destination or a non-sortable sibling in
the same host, the target and drag preview expose
`data-comins-sortable-rejection`. The default `styles.css` applies a red outline
and a `not-allowed` cursor. Override them with
`--comins-sortable-rejection-outline` and
`--comins-sortable-rejection-outline-offset`. The state is removed when the
pointer returns to a valid destination or the drag ends.

Playground:

- <http://127.0.0.1:4003/examples/handle/react>
- <http://127.0.0.1:4003/examples/accept/react>

## Touch verification scope

Browser tests send native Chromium touch input for handle sorting, body scrolling,
empty-list transfers, secondary pointers, cancellation and auto-scroll in all four
adapters. Dedicated handles use `touch-action: none`; the body remains available
for scrolling and text selection. Whole-card mode intentionally reserves its
body for dragging. These tests are not physical Galaxy or native Safari results.
