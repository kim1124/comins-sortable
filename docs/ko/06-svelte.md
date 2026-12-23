# Svelte 어댑터

Svelte는 `sortable` action을 사용합니다. area 간 이동에는 공유 scope가
필요합니다.

```svelte
<script lang="ts">
  import { sortable } from 'comins-sortable/svelte';

  type Item = { id: string; label: string };
  let items: Item[] = [
    { id: 'task-1', label: '계획' },
    { id: 'task-2', label: '구현' },
  ];

  $: options = {
    areaId: 'tasks',
    items,
    itemKey: 'id' as const,
    onItemsChange: (next: readonly Item[]) => { items = [...next]; },
  };
</script>

<div use:sortable={options}>
  {#each items as item (item.id)}
    <div>{item.label}</div>
  {/each}
</div>
```

action은 option 변경 시 등록을 갱신하고 element가 해제될 때 등록도 해제합니다.
scope를 제공하지 않으면 area 하나만 포함하는 private scope를 소유합니다. 여러
action 사이의 이동, Root lifecycle callback, 하나의 atomic `onChange`가 필요하면
`createSortableScope`를 생성해 같은 `scope`를 전달합니다.

0.1.9보다 뒤에 나오는 버전에서는 `itemKey` 함수를 포함한 option을 갱신할 때마다
인라인으로 새로 만들어도 됩니다. 같은 ID를 반환하는 함수는 변경으로 보지 않습니다. 바뀐
`itemKey`가 기존 item에 중복 ID를 만들면 갱신할 때 `DUPLICATE_ITEM_ID` 오류가
발생합니다. 이전 `itemKey`가 함수였다면 이전 목록에서 유지된 item 객체만 비교합니다.
같은 갱신에서 item을 모두 복제했거나 새로 추가한 item만 중복이면, 다음 드래그를 시작할 때
`onError`로 보고하고 그 드래그는 시작하지 않습니다. React와 Vue 어댑터도 바뀐
`itemKey`를 같은 방식으로 확인합니다.

기본 item selector는 host의 직접 자식 전체입니다. host에 비정렬 자식도 있다면
`item`을 별도로 지정합니다.

Playground: <http://127.0.0.1:4003/examples/simple/svelte>
