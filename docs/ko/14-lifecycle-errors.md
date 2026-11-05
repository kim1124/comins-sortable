# Lifecycle과 오류

Scope callback은 상태 소유권을 라이브러리로 이동하지 않고 drag lifecycle을
애플리케이션에 제공합니다.

## 전체 예제

```tsx
import { useState } from 'react';
import { SortableArea, SortableRoot } from 'comins-sortable/react';

type Item = { id: string; label: string; locked?: boolean };

export function LifecycleExample() {
  const [items, setItems] = useState<Item[]>([
    { id: 'task-1', label: '기획' },
    { id: 'task-2', label: '개발' },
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

`onBeforeDragStart`에서 `false`를 반환하면 after-drag lifecycle을 시작하지 않고
pending activation을 종료합니다. activation 이후에는 cleanup과 rollback을 먼저
수행한 뒤 `onAfterDrag`를 호출합니다. 결과 status는 `dropped`, `cancelled`,
`rejected`이며 reason으로 drop, 영역 밖, pointer cancel, Escape, blur, disabled,
수락 거부, nested cycle, unmount, stale commit, destroy, callback error를 구분합니다.

`onError`는 애플리케이션 오류 경계입니다. React와 Vue는 consumer callback에
도달하기 전의 구조적 Core 오류도 이 경계로 전달합니다. Svelte는 공유 scope에
지정한 handler를 사용하고 없으면 Core platform reporter를 사용합니다.

소유한 scope 또는 adapter instance는 반드시 destroy합니다. destroy는 여러 번
호출해도 안전하며 활성 작업을 취소하고 pointer capture, frame, listener,
animation, placeholder, rollback 상태를 모두 해제합니다.

`onChange` 호출만 성공 증거로 사용하지 않습니다. 제어 렌더가 검증되고
`onAfterDrag({ status: 'dropped' })`가 호출되어야 transaction이 완료됩니다.

## 동기 callback과 재진입 취소 (1.0.0)

Lifecycle callback, 제어형 item setter, copy factory는 동기로 실행하며 transaction은
반환된 Promise를 await하지 않습니다. 제어 상태는 어댑터의 일반 update·render
lifecycle을 통해 반영합니다.

제어형 transfer setter 안에서 소유 scope를 동기로 취소하거나 destroy하면 rollback과
종료가 해당 transaction을 무효화합니다. 기존 apply loop는 남은 transfer setter와
root change callback 호출 전에 중단합니다. 원래 배열 복구를 위한 rollback setter는
호출될 수 있습니다. copy factory 안에서 드래그를 동기로 취소한 경우 준비 상태를 다시
저장하거나 종료된 드래그를 commit하지 않으며 다음 복제 입력은 정상 시작할 수 있습니다.

배열·렌더링 element·사용자 렌더러 자원의 소유권은 소비자에게 유지됩니다. 이번 수정은
공개 callback·오류 code·종료 reason을 추가하지 않으며 비동기 애플리케이션 작업을
transaction에 포함하지 않습니다.

## 포인터 캡처 상실 검증 (0.1.6부터 지원)

센서는 document에서도 입력을 받습니다. 포인터 캡처 해제 자체를
`pointer-cancel`로 처리하지 않으며, 이후 document pointerup이나 취소 입력으로
활성 드래그를 종료하고 표시를 정리합니다. 0.1.6에서는 이 기존 동작을
네 어댑터의 실제 브라우저 회귀 검사로 보강했습니다. 종료 사유나 callback을
새로 추가한 변경은 아닙니다.

## 장기 scope와 메모리 (0.1.7)

완료된 세션의 상태 이력 누적을 제거하고 Core/Vanilla area disposer의 캡처 참조를 해제합니다. 동기 정리 오류 후에도 나머지 자원을 정리하며 중복 해제는 안전합니다. 소비자는 소유한 disposer와 사용자 렌더러 자원을 해제해야 합니다. Safari Inspector/Reader가 측정 중 DOM을 보유할 수 있으므로 힙 총량과 객체 소유·회수를 구분합니다. [Safari 조사와 한계](../verification/0.1.7-local-validation.md)를 참고합니다.
