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

`onError`는 애플리케이션 오류 경계이며 consumer callback에 도달하기 전의 구조적
Core 오류도 받습니다. Vanilla는 `createSortable` 옵션, React는 `SortableRoot`의
`onError` prop, Vue는 `SortableRoot`의 `:on-error` prop(`@error` 이벤트 아님), Svelte는
`createSortableScope` 옵션에 지정합니다. handler가 없으면 Core platform reporter로
보고합니다.

소유한 scope 또는 adapter instance는 반드시 destroy합니다. destroy는 여러 번
호출해도 안전하며 활성 작업을 취소하고 pointer capture, frame, listener,
animation, placeholder, rollback 상태를 모두 해제합니다.

`onChange` 호출만 성공 증거로 사용하지 않습니다. 제어 렌더가 검증되고
`onAfterDrag({ status: 'dropped' })`가 호출되어야 transaction이 완료됩니다.

## 포인터 캡처 상실 검증 (0.1.6부터 지원)

센서는 document에서도 입력을 받습니다. 포인터 캡처 해제 자체를
`pointer-cancel`로 처리하지 않으며, 이후 document pointerup이나 취소 입력으로
활성 드래그를 종료하고 표시를 정리합니다. 0.1.6에서는 이 기존 동작을
네 어댑터의 실제 브라우저 회귀 검사로 보강했습니다. 종료 사유나 callback을
새로 추가한 변경은 아닙니다.

## 장기 scope와 메모리 (0.1.7)

완료된 세션의 상태 이력 누적을 제거하고 Core/Vanilla area disposer의 캡처 참조를 해제합니다. 동기 정리 오류 후에도 나머지 자원을 정리하며 중복 해제는 안전합니다. 소비자는 소유한 disposer와 사용자 렌더러 자원을 해제해야 합니다. Safari Inspector/Reader가 측정 중 DOM을 보유할 수 있으므로 힙 총량과 객체 소유·회수를 구분합니다. [Safari 조사와 한계](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.7-local-validation.md)를 참고합니다.

## 0.1.8 변경 사항

`pull` 안에서 취소하거나 파괴하면 활성화 대기를 중단하며 after-drag를
호출하지 않습니다. `accept` 안에서는 활성 드래그를 한 번 종료하고 표시를
모두 정리합니다. Vanilla 롤백은 끄는 원본을 포함하여 앱이 삭제한 항목을
삭제된 상태로 유지하고, 영향 영역 밖으로 옮긴 스냅샷 항목도 끄는 원본을 포함해 가져오지
않습니다. 피드백 복원은 원본이 원래 부모 또는 현재 placeholder 목적지에
남아 있을 때만 적용합니다. 앱이 추가한 항목도 보존합니다.

## 드래그 뒤의 click (0.1.10부터)

드래그한 뒤 포인터를 놓으면 브라우저가 `click`을 보낼 수 있습니다. 0.1.10부터는
이 click이 item에 닿기 전에 막으므로, 드래그로 링크 item이 열리거나 item의 click 처리기가
실행되지 않습니다. 원래 자리에 놓았거나 Escape로 취소한 드래그에도 적용됩니다.

드래그로 시작되지 않은 누름, 다음 클릭, 키보드 클릭과 `element.click()`은 그대로
동작합니다. click은 area 요소에서 막으므로 그보다 위에 있는 capture 리스너에는 계속
전달될 수 있습니다. React의 `onClickCapture`는 root에서 실행되므로 item에 지정해도
호출됩니다. item 동작에는 `onClick`을 사용합니다.

앱이 `onDragStart`에서 플래그를 켜 이 click을 무시하고 item의 click 처리기에서만 플래그를 끈다면, 다음
`pointerdown`에서도 플래그를 꺼야 합니다. 이 click이 더는 item에 오지 않으므로 그대로 두면 다음
정상 클릭이 무시됩니다. `event.detail`이 `0`인 click에는 플래그를 적용하지 않습니다. 키보드 클릭과
`element.click()`은 `pointerdown` 없이 올 수 있습니다.
