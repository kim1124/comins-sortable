# Vue Adapter

Vue uses `v-model` on `SortableArea` and an item slot for direct sortable
children.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { SortableArea, SortableRoot } from 'comins-sortable/vue';

type Item = { id: string; label: string };
const items = ref<Item[]>([
  { id: 'task-1', label: 'Plan' },
  { id: 'task-2', label: 'Build' },
]);
</script>

<template>
  <SortableRoot>
    <SortableArea v-model="items" area-id="tasks" item-key="id">
      <template #item="{ item }">
        <div>{{ item.label }}</div>
      </template>
    </SortableArea>
  </SortableRoot>
</template>
```

`v-model` handles the `update:modelValue` controlled commit. Areas in one root
share its scope. Use `@change` on `SortableRoot` for the complete immutable
transaction and `:on-error` for an application error boundary.

In versions after 0.1.9, a changed `item-key` that gives existing items duplicate IDs
throws `DUPLICATE_ITEM_ID` during the update. See
[Svelte](06-svelte.md) for the shared rule and its exceptions.

Use `tag` for an intrinsic tag or component host and `componentProps` for host
attributes. The host must forward its element so the adapter can register it.

Playground: <http://127.0.0.1:4003/examples/simple/vue>

## Template type checking

The item model determines the type of `item-key`, the item slot, `copyItem`,
and `update:modelValue`. Check actual `.vue` files with Vue's SFC type checker;
checking only TypeScript files does not validate template inference. Explicit
`SortableArea<Item>` with `h()` remains supported. A parent Root does not infer
its transaction item type from child Areas automatically.

## Vue event errors

`@change` is dispatched through Vue's event handling. With Vue 3.5 in the
development fixture, an unhandled synchronous listener error propagates to
Sortable and ends with `error` and rollback. If `app.config.errorHandler`
consumes that error, Sortable cannot detect it: a committed model ends with
`drop`. Production Vue may also consume errors without a handler. Do not use
throwing from `@change` as a portable veto; validate with `accept` before the
change. This is an existing limitation, not an error-handling API change.
