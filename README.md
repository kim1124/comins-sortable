# Comins Sortable

[한국어 가이드](https://github.com/kim1124/comins-sortable/blob/main/docs/ko/01-quick-start.md) · [English guide](https://github.com/kim1124/comins-sortable/blob/main/docs/user/01-quick-start.md) · [Changelog](https://github.com/kim1124/comins-sortable/blob/main/CHANGELOG.md) · [Comins website](https://comins-website.vercel.app/ko/)

<a href="https://comins-website.vercel.app/ko/"><img src="https://raw.githubusercontent.com/kim1124/comins-sortable/main/example/public/comins-symbol.svg" width="64" height="64" alt="Comins brand website" /></a>

[![npm version](https://img.shields.io/npm/v/comins-sortable)](https://www.npmjs.com/package/comins-sortable)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/kim1124/comins-sortable/blob/main/LICENSE)

Comins Sortable adds drag-and-drop sorting to lists, grids, kanban boards, and nested trees.
Vanilla JavaScript, React, Vue, and Svelte share a TypeScript core with zero runtime dependencies.

**Keywords:** drag and drop, sortable list, sortable grid, kanban, nested tree, multi-drag, swap, drag handle, auto-scroll, React, Vue, Svelte, Vanilla JavaScript, TypeScript, headless

## Demo

![Comins Sortable Playground demonstrating empty-slot return, drag start areas, drop feedback styles, per-list state updates, and subtree movement](https://raw.githubusercontent.com/kim1124/comins-sortable/main/docs/assets/sortable-playground.gif?v=0.1.10)

Recorded in the React Playground with 0.1.10.

<!-- release-summary:start -->
## What's new in 0.1.10

- Behavior change: once an inner area accepts an item, an area around it whose group does not take the item no longer blocks the move. If an outer group name or `put` blocked inner moves, put that rule on the inner areas. An outer area whose group takes the item can still refuse it with `accept`, and a disabled outer area still blocks the move.
- Check your app: if an item click handler uses a flag to ignore the click after a drag, remove the flag from that handler. The click no longer reaches it, so the flag would swallow the next click instead. Keep the flag in handlers that run before the area, such as React `onClickCapture`; they still receive the click.
- Fix nested boards whose columns and cards use different groups: cards now sort and move inside a column, and columns can pass over cards.
- Stop the click that a browser sends after a drag from opening links or running item click handlers.

8 more changes are in the changelog.

[Full changelog](https://github.com/kim1124/comins-sortable/blob/main/CHANGELOG.md) · [Release status](https://github.com/kim1124/comins-sortable/blob/main/docs/verification/0.1.10-local-validation.md)

<!-- release-summary:end -->

## Installation

```sh
npm install comins-sortable
```

The optional peers are `react` and `react-dom` (`>=18.2 <20`), `vue` (`>=3.5 <4`),
and `svelte` (`>=5 <6`). Install the peers for your adapter. Vanilla needs no framework peer.

## Quick Start

In React, your app owns the item array. Use `onItemsChange` to commit the proposed order.

```tsx
import { useState } from 'react';
import { SortableArea, SortableRoot } from 'comins-sortable/react';
import 'comins-sortable/styles.css';

type Item = { id: string; label: string };

export function TaskList() {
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
        handle=".task-handle"
        onItemsChange={(nextItems) => setItems([...nextItems])}
      >
        {(item) => (
          <div>
            <button
              type="button"
              className="task-handle"
              aria-label={`Drag ${item.label}`}
              style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
            >
              ⠿
            </button>
            <span>{item.label}</span>
          </div>
        )}
      </SortableArea>
    </SortableRoot>
  );
}
```

The handle starts the drag and leaves the label selectable. See the
[handle guide](https://github.com/kim1124/comins-sortable/blob/main/docs/user/09-handle-acceptance.md).

## Choose an adapter

| Adapter | State updates | Guide |
| --- | --- | --- |
| Vanilla JavaScript | Direct DOM sorting with `createSortable` | [Vanilla guide](https://github.com/kim1124/comins-sortable/blob/main/docs/user/03-vanilla.md) |
| React | Controlled `items` and `onItemsChange` | [React guide](https://github.com/kim1124/comins-sortable/blob/main/docs/user/04-react.md) |
| Vue | `v-model` and a typed item slot | [Vue guide](https://github.com/kim1124/comins-sortable/blob/main/docs/user/05-vue.md) |
| Svelte | Controlled items and update callbacks | [Svelte guide](https://github.com/kim1124/comins-sortable/blob/main/docs/user/06-svelte.md) |

Use stable string or number IDs. Framework adapters propose updates that your app commits.
Cross-list moves need a shared scope (`SortableRoot` in React and Vue; see the Svelte and Vanilla guides for theirs).

## Features

- **Lists and kanban boards** support reordering within lists and moving or [copying](https://github.com/kim1124/comins-sortable/blob/main/docs/user/08-copy-clone.md) items between lists.
- **Drag start areas:** start drags from a [handle selector](https://github.com/kim1124/comins-sortable/blob/main/docs/user/09-handle-acceptance.md), such as a button or title, or from the whole item.
- **[Multi-drag, thresholds, swap, and grids](https://github.com/kim1124/comins-sortable/blob/main/docs/user/16-advanced-sorting.md)** let you drag several items, tune when order changes, insert into a grid, or swap two items.
- **[Nested lists and trees](https://github.com/kim1124/comins-sortable/blob/main/docs/user/12-nested-tree.md)** let you move entire subtrees. Use `createSortableTree` to map a tree schema to sortable areas. Your app renders the tree.
- **Drag feedback and scrolling:** enable [animation and auto-scroll](https://github.com/kim1124/comins-sortable/blob/main/docs/user/10-animation-auto-scroll.md), and customize [placeholders and rejected targets](https://github.com/kim1124/comins-sortable/blob/main/docs/user/13-placeholder.md).

## Browser support and limits

- Automated browser tests cover Chromium, Firefox, and WebKit. Native Safari and physical touch devices require separate verification.
- Sorting requires pointer input. Keyboard reordering is unavailable.
- In native Safari 26.6.2, title-only drags in the React Playground can leave body text selected. For selectable body text, use a [dedicated handle](https://github.com/kim1124/comins-sortable/blob/main/docs/user/09-handle-acceptance.md).
- See the [performance verification guide](https://github.com/kim1124/comins-sortable/blob/main/docs/verification/next-quality-performance.md) for large-list measurements.

## Documentation

- Quick start: [한국어](https://github.com/kim1124/comins-sortable/blob/main/docs/ko/01-quick-start.md) · [English](https://github.com/kim1124/comins-sortable/blob/main/docs/user/01-quick-start.md)
- API reference: [한국어](https://github.com/kim1124/comins-sortable/blob/main/docs/ko/15-public-api.md) · [English](https://github.com/kim1124/comins-sortable/blob/main/docs/user/15-public-api.md)
- [Documentation index](https://github.com/kim1124/comins-sortable/blob/main/docs/README.md) · [Release notes](https://github.com/kim1124/comins-sortable/blob/main/docs/releases/latest.md)
- [Earlier compatibility notes](https://github.com/kim1124/comins-sortable/blob/main/CHANGELOG.md#019)

The npm package includes the guides under `docs/user` and `docs/ko`.

## Run the Playground locally

The Playground currently provides 25 routes per adapter. Run it locally with these commands.

```sh
git clone https://github.com/kim1124/comins-sortable.git
cd comins-sortable
npm ci --ignore-scripts
npm run build
npm run dev
```

Open [the React simple-sorting example](http://127.0.0.1:4003/examples/simple/react).

## License and support

[MIT](https://github.com/kim1124/comins-sortable/blob/main/LICENSE) ·
[Issues](https://github.com/kim1124/comins-sortable/issues) ·
[Report a security issue](https://github.com/kim1124/comins-sortable/blob/main/SECURITY.md)
