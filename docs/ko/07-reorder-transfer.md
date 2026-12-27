# 정렬과 이동

하나의 Area는 자신의 제어 배열을 재정렬합니다. 같은 scope와 `group`을 사용하는
Area 사이에서는 item을 이동할 수 있습니다.

## 전체 예제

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

transaction은 Root `onChange` 전에 source에서 item을 제거하고 destination에
삽입합니다. 두 배열은 같은 제어 update 경계에서 함께 렌더해야 합니다.

`emptyInsertThreshold`는 세로·가로 방향 빈 Area의 주축 크기만 0일 때 drop 가능한 주축 영역을 확장합니다. 기본값은 `8`이며, `direction="auto"`인 빈 Area는 세로로 판정합니다. grid 방향, 주축 크기가 0보다 큰 Area, 너비와 높이가 모두 0인 Area에는 적용하지 않습니다. 빈 Area를 감싼 다른 Area 위에 포인터가 있을 때도 적용하지 않습니다.
`accept(context)`는 pointer frame마다 destination에 대해 한 번 평가됩니다.
`false` 반환, `disabled`, 영역 밖 drop 또는 제어 commit 실패는 원본 순서를
유지합니다.

0.1.10부터 세로·가로 목록의 양 끝에서 32 CSS px 이내로 벗어난 곳에 놓아도 항목을 그 끝에
놓습니다. 직전까지 그 목록이 목적지였고, 포인터가 목록의 옆이나 다른 Area 위에 있지 않아야 합니다.
Placeholder는 놓을 수 있는 곳에서만 보입니다.

다음 경우에는 지금처럼 취소합니다.

- grid Area와 원본 Area 안의 `swap`·복사
- 빈 목록처럼 끌고 있는 항목 말고 자리를 차지하는 항목이 없는 목록
- 항목이 거꾸로 또는 오른쪽에서 왼쪽으로 놓인 목록
- 여러 줄로 놓였거나 `flex-wrap: wrap`·`wrap-reverse`를 쓴 목록
- 끌고 있지 않은 항목이나 Placeholder가 `display: inline`인 목록
- 끌고 있지 않은 항목 중 SVG 요소가 있는 목록
- 목록 자체나 컨테이너가 내용을 스크롤하거나 자르는 목록

Playground:

- <http://127.0.0.1:4003/examples/simple/react>
- <http://127.0.0.1:4003/examples/two-lists/react>
- <http://127.0.0.1:4003/examples/empty/react>
- <http://127.0.0.1:4003/examples/accept/react>

## 놓는 시점의 수락 판정

입력이 같은 pointerup은 마지막 대상 판정을 재사용합니다. 마지막 이동
뒤 앱 상태만 바꾸면 `accept`를 다시 호출하지 않습니다. 대기 중인 이동,
놓는 좌표·수정키 변경, 감지된 스크롤은 확정 전에 대상을 한 번 갱신합니다.
이미 수락된 정지 상태의 목적지를 앱이 철회해야 하면 활성 드래그를 명시적으로
취소하십시오.
