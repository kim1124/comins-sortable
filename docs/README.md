# Comins Sortable Documentation

<!-- release-summary:start -->
## 0.1.10 changes / 주요 변경

- Behavior change: once an inner area accepts an item, an area around it whose group does not take the item no longer blocks the move. If an outer group name or `put` blocked inner moves, put that rule on the inner areas. An outer area whose group takes the item can still refuse it with `accept`, and a disabled outer area still blocks the move.
- Check your app: if an item click handler uses a flag to ignore the click after a drag, remove the flag from that handler. The click no longer reaches it, so the flag would swallow the next click instead. Keep the flag in handlers that run before the area, such as React `onClickCapture`; they still receive the click.
- Fix nested boards whose columns and cards use different groups: cards now sort and move inside a column, and columns can pass over cards.
- Stop the click that a browser sends after a drag from opening links or running item click handlers.
- Fix wrong insertion positions in lists that contain `display: none` items.
- Fix errors when React and Svelte update several areas with options created on every render.
- Keep item styles, focus and position values that the application changes during a drag.
- Fix inline `margin` and `transition` values written for one side or part, such as `marginBottom`, being lost after a drag.
- Fix the placeholder collapsing when a class makes an inline element such as a link a block, and taking a whole line among inline-block items.
- Fix a move to the first or last place being cancelled when the pointer goes slightly past that end of a list.
- Fix the first insertion position with `swapThreshold` in another area, and multi-drag selections left behind after a transfer.
- Fix the Svelte action keeping the previous `item` selector when only that option changes.

- 동작 변경: 안쪽 영역이 항목을 받으면, 그 항목의 그룹을 받지 않는 바깥 영역은 더 이상 이동을 막지 않습니다. 바깥 그룹 이름이나 `put`으로 안쪽 이동을 막았다면 그 조건을 안쪽 영역으로 옮깁니다. 그룹을 받는 바깥 영역의 `accept`와 비활성인 바깥 영역은 지금처럼 이동을 막습니다.
- 확인할 점: 드래그 뒤의 click을 플래그로 무시하는 항목의 click 처리기가 있다면, 그 처리기에서 플래그를 제거합니다. 그 click이 더는 오지 않아 대신 다음 클릭이 무시됩니다. React `onClickCapture`처럼 영역보다 먼저 실행되는 처리기에는 click이 계속 오므로 플래그를 유지합니다.
- 컬럼과 카드의 그룹이 다른 중첩 보드에서 카드가 컬럼 안에서 정렬·이동되지 않고, 컬럼이 카드 위를 지나지 못하던 문제를 수정했습니다.
- 드래그가 끝난 뒤 브라우저가 보내는 click으로 링크가 열리거나 항목의 click 처리기가 실행되지 않게 했습니다.
- `display: none` 항목이 있는 목록에서 삽입 위치가 어긋나던 문제를 수정했습니다.
- React와 Svelte에서 렌더마다 새로 만든 옵션으로 여러 영역을 갱신할 때 오류가 나던 문제를 수정했습니다.
- 드래그 중 앱이 바꾼 항목의 스타일, 포커스, 위치 값을 유지합니다.
- `marginBottom`처럼 일부만 쓴 인라인 `margin`과 `transition` 값이 드래그 뒤 사라지던 문제를 수정했습니다.
- 링크처럼 원래 인라인인 요소를 class로 블록으로 만든 목록에서 드래그 중 빈자리가 사라지던 문제와, `inline-block` 항목 사이에서 빈자리가 한 줄을 모두 차지하던 문제를 수정했습니다.
- 목록의 맨 앞이나 맨 끝으로 옮길 때 포인터가 목록 끝을 조금만 벗어나도 이동이 취소되던 문제를 수정했습니다.
- 다른 영역에 처음 들어갈 때 `swapThreshold`의 삽입 위치가 어긋나던 문제와, 이동 뒤 `multiDrag` 선택이 남던 문제를 수정했습니다.
- Svelte 액션에서 `item` 선택자만 바꾸면 이전 선택자가 남던 문제를 수정했습니다.

[Release notes](./releases/latest.md) · [검증·배포 상태](./verification/0.1.10-local-validation.md)

<!-- release-summary:end -->

This directory separates current user guidance from historical implementation
plans and design records.

이 디렉터리는 현재 사용자 가이드와 과거 구현 계획·설계 기록을 분리합니다.

## Known limitation

A previous native Safari 26.6.2 check recorded retained body-text selection
after title-origin dragging in the React Playground. Native Safari has not
been revalidated for this candidate. The [handle guide](./user/09-handle-acceptance.md) describes
the open issue and the default dedicated-handle mode.

이전 실제 Safari 26.6.2 검사에서 React Playground 제목 드래그 후 본문 선택이
남는 결함을 기록했습니다. 이번 후보에서 실제 Safari를 다시 검증하지는 않았습니다. [핸들 가이드](./ko/09-handle-acceptance.md)에 미해결 상태와
기본 전용 핸들 방식을 안내합니다.

## User guides

The user guides describe Comins Sortable's public APIs. Use the
repository Playground to try multi-drag, thresholds, grid, and swap.

사용자 가이드는 Comins Sortable의 공개 API 사용법을 설명합니다.
저장소 Playground에서 다중 드래그, threshold, grid, swap을 확인할 수 있습니다.

| English | 한국어 | Playground examples |
| --- | --- | --- |
| [01 Quick Start](./user/01-quick-start.md) | [01 빠른 시작](./ko/01-quick-start.md) | `simple` |
| [02 Core Concepts](./user/02-core-concepts.md) | [02 핵심 개념](./ko/02-core-concepts.md) | all examples |
| [03 Vanilla JavaScript](./user/03-vanilla.md) | [03 Vanilla JavaScript](./ko/03-vanilla.md) | all examples |
| [04 React](./user/04-react.md) | [04 React](./ko/04-react.md) | all examples |
| [05 Vue](./user/05-vue.md) | [05 Vue](./ko/05-vue.md) | all examples |
| [06 Svelte](./user/06-svelte.md) | [06 Svelte](./ko/06-svelte.md) | all examples |
| [07 Reorder and Transfer](./user/07-reorder-transfer.md) | [07 정렬과 이동](./ko/07-reorder-transfer.md) | `simple`, `two-lists`, `empty`, `accept` |
| [08 Copy and Clone](./user/08-copy-clone.md) | [08 복제](./ko/08-copy-clone.md) | `clone`, `custom-clone`, `modifier-copy` |
| [09 Handle and Acceptance](./user/09-handle-acceptance.md) | [09 핸들과 수락 정책](./ko/09-handle-acceptance.md) | `handle`, `accept` |
| [10 Animation and Auto-scroll](./user/10-animation-auto-scroll.md) | [10 애니메이션과 자동 스크롤](./ko/10-animation-auto-scroll.md) | `transition`, `auto-scroll` |
| [11 Custom Hosts and Slots](./user/11-hosts-slots.md) | [11 사용자 host와 slot](./ko/11-hosts-slots.md) | `third-party`, `footer-slot`, `header-slot`, `two-list-slots` |
| [12 Nested Lists and Tree](./user/12-nested-tree.md) | [12 중첩 목록과 Tree](./ko/12-nested-tree.md) | `nested`, `nested-controlled`, `functional-third-party`, `tree` |
| [13 Placeholder Styling](./user/13-placeholder.md) | [13 Placeholder 스타일](./ko/13-placeholder.md) | `custom-placeholder`, `skeleton-placeholder` |
| [14 Lifecycle and Errors](./user/14-lifecycle-errors.md) | [14 Lifecycle과 오류](./ko/14-lifecycle-errors.md) | all examples |
| [15 Public API Reference](./user/15-public-api.md) | [15 Public API 레퍼런스](./ko/15-public-api.md) | package entry points |
| [16 Advanced Sorting](./user/16-advanced-sorting.md) | [16 고급 정렬](./ko/16-advanced-sorting.md) | `transitions`, `thresholds`, `swap`, `grid`, `swap-grid` |

Every Playground route uses:

```text
http://127.0.0.1:4003/examples/<example>/<adapter>
```

`<adapter>` is `vanilla`, `react`, `vue`, or `svelte`. Use **View code** in the
Playground to compare the same feature across adapters.

There are 25 examples for each of the four adapters. By default, drag the left handle to
sort, and select the body text to copy it. Drag start areas additionally compares
title-only and whole-card modes. Drop feedback styles compares acceptance and
custom CSS across two lists. For multi-drag, modifier-click the
handles. Table-row and table-column demos are no longer included.

네 어댑터 각각에 25개 예제가 있습니다. 기본 정렬은 왼쪽 핸들, 텍스트 선택·복사는
본문에서 수행합니다. 드래그 시작 영역 예제는 제목·전체 카드 모드도 비교하며,
드롭 피드백 스타일 예제는 두 목록에서 수락 여부와 사용자 CSS를 비교합니다.
다중 선택은 보조키와 핸들 클릭을 사용합니다.
테이블 행·열 데모는 현재 제공하지 않습니다.

In React, Vue, and Svelte **Per-list state control** (`nested-controlled`), change a child array while
keeping the parent order. In **Subtree movement** (`tree`), move Review under
Design with its descendants. Both examples explain their initial data structure,
steps, and expected results. The [Playground preview](./playground-preview.md)
also shows empty-slot return, drag start modes, and accepted/rejected CSS feedback.

React·Vue·Svelte의 **목록별 상태 제어**(`nested-controlled`)에서는 부모 순서를 유지하면서 자식 배열을
변경하고, **하위 트리 이동**(`tree`)에서는 Review와 그 하위 항목을 Design 아래로
함께 이동합니다. 각 예제는 초기 구조·조작 순서·기대 결과를 설명합니다.
[Playground 미리보기](./playground-preview.md)에는 빈 슬롯 목록 복귀, 드래그 시작
영역 전환, 허용·거부 CSS 비교도 담았습니다.

Vanilla uses **Per-list DOM updates** on the same route: it reorders child DOM
and calls `refreshArea`. The descriptions and API labels follow the selected adapter.

같은 경로의 Vanilla 탭은 **목록별 DOM 갱신**입니다. 자식 DOM을 재배치한 뒤
`refreshArea`를 호출합니다. 설명과 API 표시는 선택한 어댑터를 기준으로 합니다.

See [Playground reference and source files](./playground-reference.md) before reusing
these examples in a documentation site. DOC 사이트에서 참조할 때는 위 문서의
어댑터 구분, 소스 파일 구성과 실행 조건을 함께 확인합니다.

## Maintainer documentation

See [versioning and documentation automation](https://github.com/kim1124/comins-sortable/blob/main/docs/verification/release-docs.md) for future releases.

### Development verification

[Clean-checkout and direct-interaction verification workflow](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/workflow.md)

[Large-list performance and resource checks](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/next-quality-performance.md)

## Historical records

`superpowers/specs` and `superpowers/plans` preserve decisions and evidence from
their recorded implementation stages. They are not current user guides.

`superpowers/specs`와 `superpowers/plans`는 당시 구현 단계의 결정과 증거를
보존하는 이력 문서이며 현재 사용자 가이드가 아닙니다.

### Verification records

- [0.1.7 staging completion and current registry status](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.7-local-validation.md)
- [0.1.7 staging work stop and documentation record](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-25-0.1.7-staging-stop.md)

- [0.1.6 candidate changes and local validation](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.6-local-validation.md)
- [0.1.6 grid correction and current verification](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-12-0.1.6-grid-collision.md)
- [0.1.6 earlier feedback follow-up and verification](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-12-0.1.6-feedback-relocation.md)
- [0.1.6 open PR snapshot](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.6-pr-status.md)
- [0.1.6 initial implementation and earlier measurements](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-12-0.1.6-implementation.md)

- [0.1.5 publication and post-publication verification](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-04-0.1.5-publication.md)
- [0.1.5 release preparation](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-04-0.1.5-release-preparation.md)

- [0.1.4 publication and post-publication verification](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-02-0.1.4-publication.md)
- [0.1.4 release preparation and current verification scope](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-02-0.1.4-release-preparation.md)
- [2026-10-02 drag consistency fixes and regression evidence](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-10-02-drag-consistency-fixes.md)
- [0.1.3 publication and post-publication verification](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-09-22-0.1.3-publication.md)
- [Pre-publication artifact and native Safari finding](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-09-22-final-artifact-safari-validation.md)

- [0.1.3 local validation after the Playground reset and feedback fixes](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.3-local-validation.md)
- [0.1.3 earlier artifact and native Safari preparation record](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/reports/2026-09-14-0.1.3-preparation.md)
- [0.1.2 runtime, browser evidence, and publication checks](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.2-release-candidate.md)
- [0.1.2 performance and memory verification](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.2-performance.md)
- [0.1.2 test gap audit](https://github.com/kim1124/comins-sortable/blob/bb1f8405e6cdef9ee98bf351e2f688c22bfc19a1/docs/verification/0.1.2-test-gap-audit.md)
- [Playground GIF source and capture details](./playground-preview.md)

Version 0.1.5 was published on 2026-10-04.
The public tarball matches the workflow artifact; integrity, registry signature,
provenance, and consumer installation checks passed. See its publication record above.
The 0.1.3 local validation index separates each follow-up and its verified source.
Earlier tarball, consumer, and native Safari checks do not cover subsequent
source changes. The 0.1.2 records remain historical. The refreshed GIF was
captured from the 0.1.7 source on 2026-12-13. Local validation and
capture do not establish publication status.
Version 0.1.3 was published on 2026-09-22; the publication record above documents
the exact public artifact, signatures, provenance, consumer checks, and closure.

0.1.5는 2026-10-04에 공개됐습니다.
공개 파일과 워크플로 파일의 일치, 무결성·레지스트리 서명·출처·소비자 설치
검증을 통과했습니다. 세부 근거는 위 0.1.5 배포 기록에서 확인할 수 있습니다.
0.1.3 로컬 검증 색인은 후속 작업별 검증 소스와 범위를 구분합니다. 이전
tarball·소비자·실제 Safari 검증을 이후 변경 소스의 결과로 사용하지 않습니다. 0.1.2 기록은 이력으로
유지하고, GIF는 2026-12-13에 0.1.7 소스로 다시 촬영했습니다.
로컬 검증과 촬영이 배포 완료를 의미하지는 않습니다.
0.1.3은 2026-09-22에 공개되었습니다. 위 배포 기록에서 실제 공개 파일·서명·출처·
소비자 검증과 배포 종료 상태를 확인할 수 있습니다.
