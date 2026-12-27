<script lang="ts">
  import { createSortableScope, sortable } from '../../src/svelte.js';

  // Regression fixture: the action receives a new option object, group and accept
  // on every update. No onError is passed, so an adapter error reaches the page.
  type Item = { id: string };
  let todo = $state.raw<Item[]>([{ id: 'a' }, { id: 'b' }]);
  let done = $state.raw<Item[]>([{ id: 'c' }, { id: 'd' }]);
  let renders = $state(0);
  const record = { changes: [] as string[], after: [] as string[] };
  const scope = createSortableScope<Item>({
    onChange: (change) => { record.changes.push(change.operation); },
    onAfterDrag: (result) => { record.after.push(`${result.status}/${result.reason}`); },
  });
  let acceptedBy = -1;
  // Reading the count while the options are created makes every render update the action.
  const acceptFor = (count: number) => (): boolean => { acceptedBy = count; return true; };
  function exchange(): void {
    const [first, ...rest] = done;
    done = [...rest, todo[0]!];
    todo = [...todo.slice(1), first!];
  }
  window.__inlineOptions = {
    acceptedBy: () => acceptedBy,
    state: () => ({ areas: { todo: todo.map((item) => item.id), done: done.map((item) => item.id) }, ...record }),
  };
</script>

<div data-test-scroll>
  <div role="list" use:sortable={{ scope, areaId: 'todo', group: { name: 'tasks' }, items: todo, itemKey: 'id', accept: acceptFor(renders), onItemsChange: (items) => { todo = [...items]; } }}>
    {#each todo as item (item.id)}<div role="listitem" data-sortable-id={item.id}>{item.id}</div>{/each}
  </div>
  <div role="list" use:sortable={{ scope, areaId: 'done', group: { name: 'tasks' }, items: done, itemKey: 'id', accept: acceptFor(renders), onItemsChange: (items) => { done = [...items]; } }}>
    {#each done as item (item.id)}<div role="listitem" data-sortable-id={item.id}>{item.id}</div>{/each}
  </div>
</div>
<button type="button" data-test-exchange onclick={exchange}>Exchange first items</button>
<button type="button" data-test-render onclick={() => { renders += 1; }}>Rendered {renders}</button>
