# Vue 어댑터

Vue는 `SortableArea`의 `v-model`과 item slot으로 직접 정렬 자식을 렌더합니다.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { SortableArea, SortableRoot } from 'comins-sortable/vue';

type Item = { id: string; label: string };
const items = ref<Item[]>([
  { id: 'task-1', label: '계획' },
  { id: 'task-2', label: '구현' },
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

`v-model`이 `update:modelValue` 제어형 commit을 처리합니다. 같은 Root 아래의
Area는 scope를 공유합니다. 전체 불변 transaction은 `SortableRoot`의 `@change`,
애플리케이션 오류 경계는 `:on-error`에서 처리합니다.

0.1.9보다 뒤에 나오는 버전에서는 바뀐 `item-key`가 기존 item에 중복 ID를 만들면 갱신 중
`DUPLICATE_ITEM_ID` 오류가 발생합니다. 공통 규칙과 예외는 [Svelte](06-svelte.md)를
참고합니다.

`tag`에는 HTML tag 또는 component host를 지정하고 `componentProps`에는 host
속성을 전달합니다. 사용자 component는 adapter가 등록할 실제 element를 전달해야
합니다.

Playground: <http://127.0.0.1:4003/examples/simple/vue>

## 템플릿 타입 검사

항목 모델에서 `item-key`, item 슬롯, `copyItem`, `update:modelValue` 타입을
추론합니다. TypeScript 파일만 검사해서는 템플릿 추론을 검증할 수 없으므로
Vue SFC 검사기로 실제 `.vue` 파일을 검사해야 합니다. 기존 `h()`와 명시적인
`SortableArea<Item>` 사용도 지원합니다. 부모 Root가 자식 Area에서 트랜잭션의
항목 타입을 자동으로 추론하지는 않습니다.

## Vue 이벤트 오류

`@change`는 Vue 이벤트 처리 경로를 거칩니다. Vue 3.5 개발 fixture에서는
처리되지 않은 동기 리스너 예외가 Sortable로 전달되어 `error`와 롤백으로
끝납니다. `app.config.errorHandler`가 예외를 소비하면 Sortable이 실패를
감지할 수 없어 반영된 모델은 `drop`으로 끝납니다. 프로덕션 Vue도 처리기
없이 예외를 소비할 수 있습니다. `@change`에서 던지는 예외를 이식 가능한
거부 방법으로 쓰지 말고 변경 전 `accept`에서 검증하십시오. 기존 제한을
명시한 것으로 오류 처리 API 변경은 아닙니다.
