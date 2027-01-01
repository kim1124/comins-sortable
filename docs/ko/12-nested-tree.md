# 중첩 목록과 Tree

`getAreas`는 Area 설명자를 반환하며 중첩 DOM을 만들지 않습니다. 계층형 화면이
필요하면 각 자식 Area를 해당 부모 항목 안에 렌더합니다. 설명자를 평면으로
나열하는 화면과 재귀적인 Tree 화면은 구분합니다.

중첩 Area는 자신의 parent item을 선언합니다. 이 정보로 parent를 자신의 하위
descendant로 이동하는 cycle을 collision 단계에서 거부합니다.

`createSortableTree`는 하나의 불변 tree 값을 위한 framework-neutral adapter입니다.
컴포넌트를 렌더하거나 상태를 소유하지 않습니다.

## 전체 예제

```ts
import { createSortableTree } from 'comins-sortable/core';
import type { FrameworkSortableChange } from 'comins-sortable/core';

export type Node = {
  id: string;
  label: string;
  children: readonly Node[];
};

const tree = createSortableTree<Node>({
  rootAreaId: 'root',
  getNodeId: (node) => node.id,
  getChildren: (node) => node.children,
  withChildren: (node, children) => ({ ...node, children }),
  getChildrenAreaId: (node) => `children-${node.id}`,
});

export const initialNodes: readonly Node[] = [
  {
    id: 'planning',
    label: '기획',
    children: [{ id: 'scope', label: '범위 정의', children: [] }],
  },
  { id: 'delivery', label: '개발', children: [] },
];

export function getTreeAreas(nodes: readonly Node[]) {
  return tree.getAreas(nodes);
}

export function updateTreeArea(
  nodes: readonly Node[],
  areaId: string,
  nextItems: readonly Node[],
) {
  return tree.updateArea(nodes, areaId, nextItems);
}

export function applyTreeChange(
  nodes: readonly Node[],
  change: FrameworkSortableChange<Node>,
) {
  return tree.applyChange(nodes, change);
}
```

`getTreeAreas(nodes)`의 각 결과를 프레임워크 Area로 렌더합니다. 결과의 `areaId`,
`items`, 선택형 `parent`를 그대로 전달합니다.

하나의 tree가 여러 area를 관리하면 같은 area 안의 재정렬을 포함한 모든 드롭 변경을
예제의 `applyTreeChange`로 한 번에 반영합니다.

- React는 `SortableRoot`의 `onChange`, Vue는 `SortableRoot`의 `@change`, Svelte는 공유
  scope의 `onChange`에서 호출합니다.
- React와 Svelte의 `onItemsChange`에서는 tree를 바꾸지 않습니다. Vue Area에는
  `v-model` 대신 `:model-value`만 전달합니다.
- 어댑터는 영역별 setter로 이전 값을 복원하므로 이 방식에서는 앱이 직접 복원합니다.
  변경을 반영하기 직전의 tree와 반영한 tree를 함께 보관합니다. `onAfterDrag`의 `status`가
  `dropped`가 아니고 현재 tree가 반영한 tree와 같으면 직전 tree로 되돌립니다. 그 사이
  tree가 다른 이유로 바뀌었다면 덮어쓰지 말고 이동한 부분만 되돌립니다. 결과를 처리한
  뒤에는 보관한 값을 비웁니다.
- 실패할 수 있는 계산은 상태를 반영하기 전에 마칩니다. Vue는 `@change`에서 발생한
  오류를 직접 처리할 수 있어, 상태를 반영한 뒤 오류가 나도 `dropped`로 끝날 수 있습니다.

`updateArea`는 한 area의 직계 item을 드롭과 별개로 바꿀 때 사용합니다. 이전 렌더의 값이
아니라 최신 tree를 넘깁니다. 이미 tree에 있는 node는 넘긴 값과 관계없이 현재 하위
collection을 유지합니다. React에서는
`setNodes((current) => updateTreeArea(current, areaId, nextItems))`처럼 작성합니다.

영역 간 이동을 source와 destination의 `updateArea` 호출로 나누면 다음 문제가 생길 수
있습니다.

- 이동한 item이 오래된 하위 collection을 담고 있으면 그 값이 tree에 다시 들어갑니다.
- source에 같은 ID가 남은 tree에 destination을 갱신하면 `DUPLICATE_ITEM_ID`로 실패합니다.
- 0.1.8까지는 이동을 되돌릴 때 source를 먼저 복원해 같은 오류가 났고, 이동한 item과 하위
  item이 tree에서 사라질 수 있었습니다. 0.1.9부터는 destination을 먼저 복원합니다.
- 0.1.10까지는 되돌리기 전에 앱이 관련 area나 그 부모, 이동한 item의 하위를 다시
  바꿨다면 그 변경이나 이동한 item을 잃을 수 있습니다.

0.1.11부터 영역별 setter로 되돌릴 때는 드래그가 이동한 item만 되돌립니다.

- 이동하지 않은 item은 변경을 반영한 뒤 앱이 추가·삭제·이름 변경한 item을 포함해 현재
  객체와 순서를 유지합니다.
- 이동한 item은 현재 객체로 돌아가므로 그 수정과 현재 하위 collection이 유지됩니다. 영역
  간 이동한 item은 destination을 먼저 갱신한 뒤 source에서 남아 있는 가장 가까운 원래
  이웃 옆으로 돌아갑니다. 재정렬·swap한 item은 같은 area에서 남아 있는 가장 가까운 원래
  이웃 옆으로 돌아갑니다. 복사본은 destination에 남아 있을 때만 제거합니다.
- 앱이 다른 등록 area로 옮긴 이동 item은 그 자리에 둡니다. 앱이 삭제한 재정렬 item은
  삭제된 상태로 둡니다. 영역 간 이동한 item을 앱이 모든 area에서 삭제했으면 드래그 전
  값으로 source에 복원합니다.
- 영향받은 area의 setter는 지금처럼 한 번씩 호출합니다. 첫 쓰기 전에 area나 item ID를
  읽지 못하거나 교체된 area와 현재 area가 같은 이동 ID를 가지면 setter를 호출하지 않고
  오류를 던집니다. setter 사이의 읽기 실패는 남은 쓰기를 멈춥니다. 앞선 롤백 setter가
  item을 다른 등록 area로 옮겼거나 분리된 area가 그 item을 계속 가지면 그 item은 다시
  넣지 않고, 나머지 item을 복원한 뒤 코드가 `DUPLICATE_ITEM_ID`인 `SortableError`를
  던집니다. 드롭 변경 자체의 오류가 있으면 그 오류가 우선합니다.
- 되돌리기 시작 전에 영향받은 area가 교체되거나 재등록되었으면 setter를 호출하지 않습니다.
  이후 쓰기 대기 중인 area의 교체·재등록 또는 관찰 중 등록 상태 변경이 있으면 남은 쓰기를
  중단합니다. 선행 오류가 없다면 코드가 `INVALID_OPTION`인 `SortableError`를 던집니다.
  이미 반영된 쓰기는 유지되므로 되돌리기는 원자적이지 않습니다.
- 복사본은 실제로 놓인 destination area에서만 제거합니다. 앱이 복사본을 원래 source 등
  다른 area로 옮겼으면 그대로 둡니다.
- 제한: 이동 ID의 위치는 영향받은 area와 그 group의 등록 area에서만 추적합니다. 다른
  group에 같은 ID가 있어도 되돌리기를 막지 않으며, 영향받은 group 밖으로 옮긴 item은
  추적하지 않습니다.
- 제한: 계속 등록된 destination의 setter가 갱신을 대기열에 넣으면, 다음 렌더 전까지 destination에
  item이 보이는 동안에도 source에 복원합니다. destination이 그 갱신을 무시하면 item이 두
  area에 모두 나타납니다. 대기열의 setter가 아직 반영하지 않은 값은 보존하지 않습니다.

알 수 없는 area, node·area ID 중복 또는 cycle은 입력을 변경하지 않고
실패합니다. 순환 이동을 적용하면 코드가 `INVALID_OPTION`인 `SortableError`가 발생합니다.

## Playground 예제의 차이

- **중첩 목록**의 React·Vue·Svelte 탭은 루트와 자식 배열을 별도로 관리합니다. DOM 중첩, `parent` 관계,
  목록 간 항목 이동을 설명합니다.
- **목록별 상태 제어**(`nested-controlled`)의 React·Vue·Svelte 탭은 부모·자식 배열을 별도로 갱신합니다.
  자식 순서 뒤집기를 누르면 부모 순서는 유지하면서 자식 배열만 바뀝니다.
  화면의 초기 데이터 구조와 조작 안내에서 배열별 갱신 결과를 비교할 수 있습니다.
- **목록별 DOM 갱신**은 같은 `nested-controlled` 경로의 Vanilla 탭입니다. 자식 DOM을
  직접 재배치한 뒤 `refreshArea`를 호출합니다. 배열 상태를 갱신하는 예제가 아니며,
  일반 중첩 목록도 Vanilla에서는 DOM 기반으로 동작합니다.
- **하위 트리 이동**(`tree`)은 재귀적인 `children` 값 하나를 관리하고
  `createSortableTree`로 각 Area를 구합니다. 초기 구조는 Research → Review →
  Document/Observe의 3단계이며, Design에는 빈 자식 영역이 있습니다. Review를
  Design 안으로 옮기면 두 하위 항목도 함께 이동합니다. 이동 후 부모 관계도
  갱신됩니다.

이 화면에서 부모를 드래그하면 내부의 자식 영역도 함께 움직이며 자기 하위 영역은
드롭 대상이 되지 않습니다. 따라서 Research를 자신의 Review 영역으로 옮기는
조작으로 명시적인 순환 거부 표시를 확인하는 예제는 아닙니다. Core는 `parent` 관계상
자기 하위인 영역을 드롭 대상으로 인식하면 `nested-cycle`로 거부합니다.
직접 가리킨 영역과 삽입 임계값 안에 들어온 빈 영역에 모두 적용됩니다.
이 거부 사유를 관찰하려면 논리적인 하위 영역이 드래그 중에도 별도로 노출되어 있어야 합니다.

React·Vue·Svelte의 목록별 상태 제어와 하위 트리 이동은 모두 제어형이며 같은 Core 정렬 엔진을
사용합니다. 순환 이동 방지도 공통입니다. 차이는 목록별 배열 갱신과 하나의 트리에서
부모 변경·하위 트리 보존을 관리하는 방식입니다. 화면의 구조 도식은 초기 상태의
요약이며, 이동 후 현재 상태는 실제 카드 배치에서 확인합니다.

새 [Playground GIF](../playground-preview.md)에서 자식 배열만 변경하는 장면과
Review가 하위 항목을 포함하여 이동하는 장면을 비교할 수 있습니다.

Playground:

- <http://127.0.0.1:4003/examples/nested/react>
- <http://127.0.0.1:4003/examples/nested-controlled/react>
- <http://127.0.0.1:4003/examples/functional-third-party/react>
- <http://127.0.0.1:4003/examples/tree/react>
