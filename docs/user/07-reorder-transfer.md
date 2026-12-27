# Reorder and Transfer

One area reorders its controlled array. Areas with the same scope and `group`
can transfer an item.

## Complete example

```tsx
import { useState } from 'react';
import { SortableArea, SortableRoot } from 'comins-sortable/react';

type Item = { id: string; label: string };

export function TransferExample() {
  const [todo, setTodo] = useState<Item[]>([
    { id: 'task-1', label: 'Plan' },
    { id: 'task-2', label: 'Build' },
  ]);
  const [done, setDone] = useState<Item[]>([]);

  return (
    <SortableRoot<Item>>
      <SortableArea
        areaId="todo"
        group="tasks"
        items={todo}
        itemKey="id"
        onItemsChange={(next) => setTodo([...next])}
      >
        {(item) => <div>{item.label}</div>}
      </SortableArea>

      <SortableArea
        areaId="done"
        group="tasks"
        items={done}
        itemKey="id"
        emptyInsertThreshold={24}
        onItemsChange={(next) => setDone([...next])}
      >
        {(item) => <div>{item.label}</div>}
      </SortableArea>
    </SortableRoot>
  );
}
```

The transaction removes the item from the source and inserts it into the
destination before root `onChange` runs. Both arrays must render in the same
controlled update boundary.

`emptyInsertThreshold` expands the usable primary axis of an empty vertical or horizontal area whose
primary size is 0. The default is `8`, and an empty area with `direction="auto"`
resolves to vertical. It does not apply to grid areas, areas with a non-zero
primary size, or areas whose width and height are both 0. It also has no effect
while the pointer is over an area that surrounds the empty area.
`accept(context)` evaluates a destination once per pointer frame. Returning
`false`, setting `disabled`, dropping outside, or failing controlled commit
leaves the original order intact.

Since 0.1.10, a drop up to 32 CSS pixels past an end of a vertical or horizontal
list still places the item at that end. The list must have been the destination
just before, and the pointer must not be beside the list or over another area.
The placeholder is visible only where a drop is possible.

These keep cancelling there:

- grid areas, and `swap` or copying within the source area
- lists where no other item takes up space, such as empty lists
- reversed or right-to-left lists
- lists on several lines, or with `flex-wrap: wrap` or `wrap-reverse`
- lists where an item that is not dragged or the placeholder is `display: inline`
- lists where an item that is not dragged is an SVG element
- lists that scroll or clip their content themselves or through a container

Playground:

- <http://127.0.0.1:4003/examples/simple/react>
- <http://127.0.0.1:4003/examples/two-lists/react>
- <http://127.0.0.1:4003/examples/empty/react>
- <http://127.0.0.1:4003/examples/accept/react>

## Release-time acceptance

An unchanged pointerup reuses the last evaluated destination; changing only
application state after the last movement does not re-run `accept`. A queued
move, changed release coordinates/modifiers, or detected scroll refreshes the
destination once before commit. Explicitly cancel the active drag when an
application needs to revoke an already accepted stationary destination.
