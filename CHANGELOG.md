# Changelog

All notable behavior and public API changes to this project are recorded here.

## 0.1.11

### Highlights

- With `styles.css`, fix the other items moving by the item's margin when a drag starts in a list that spaces its items with `margin` instead of `gap`.
- In React, Vue, and Svelte, a drag that ends without a drop now undoes only the items it moved. Items that the application added, removed, renamed, or reordered after the drop change was applied, and edits to the moved item itself, are no longer overwritten with the values from before the drag.

### 주요 변경

- `styles.css`를 쓰면, 항목 간격을 `gap`이 아니라 `margin`으로 준 목록에서 드래그를 시작하면 나머지 항목이 그 여백만큼 움직이던 문제를 수정했습니다.
- React, Vue, Svelte에서 드롭 없이 끝난 드래그는 이동한 항목만 되돌립니다. 드롭 변경을 반영한 뒤 앱이 추가·삭제·이름 변경·재정렬한 항목과 이동한 항목 자체의 수정은 더 이상 드래그 전 값으로 덮어쓰지 않습니다.

### Behavior and compatibility

- With `styles.css`, the placeholder takes the margin that the dragged item had where the drag started. `styles.css` applies it through a zero-specificity rule, so any margin that the application sets for the placeholder, through `placeholder.className`, a tag and class such as `div.my-placeholder { margin: 0 }`, or the placeholder attributes, still wins. An unlayered rule without specificity, such as `* { margin: 0 }`, that comes after `styles.css` also wins. The vertical margins of an inline item and the margins of table parts are not copied.
- Without `styles.css`, the placeholder margin is unchanged. Applications that gave `placeholder.className` the item margin as a workaround can keep it. The public API and dependencies are unchanged.
- Adapter rollback keeps the current objects and order of the items it did not move and restores each moved item with its current object. A transferred item returns next to its nearest surviving original neighbor in the source area; a reordered or swapped item returns next to its nearest surviving original neighbor in its area; a copy is removed only while it is still in its destination. Each affected area setter is still called once, destination first for a transfer.
- Rollback leaves a moved item where the application put it when it is already in another registered area. A reordered item that the application deleted stays deleted. A transferred item that the application deleted everywhere returns to its source with its value from before the drag.
- If reading an area or its item IDs fails before rollback writes anything, or the same moved ID is held by a replaced and a current area, rollback calls no setter and throws. A read failure between setters stops the remaining writes. When an earlier rollback setter moves an item into another registered area, or a detached area still holds it, that item is not inserted again and rollback throws `SortableError` with code `DUPLICATE_ITEM_ID` after restoring the other items. An error from the drop change itself still takes precedence.
- Rollback rejects a replaced or re-registered affected area before writing, and stops remaining writes if a pending area is replaced or re-registered during rollback. Registration changes during observation also invalidate the current calculation. These guards report `SortableError` with code `INVALID_OPTION` unless a preceding error takes priority; earlier writes are not undone. A copy that the application moved out of its destination, including into the original source, is kept.
- Limit: moved IDs are tracked only in the affected areas and the registered areas of their groups. The same ID in another group does not block rollback, and an item moved outside the affected groups is not tracked.
- Limit: when the continuously registered destination setter queues its update, as a framework render does, the moved item is restored to the source although the destination still shows it until the next render. If the destination ignores that update, the item appears in both areas. Values that a queued setter has not committed yet are not preserved.

## 0.1.10

### Highlights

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

### 주요 변경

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

### Behavior and compatibility

- A nested area with a different group name whose `put` does not take the dragged item no longer blocks a move in the surrounding area of the item's group. If the nested group takes the item but its `accept` returns `false` or it is disabled, the move is still rejected instead of falling through to the outer area.
- Once a nested area accepts the item, an area around it whose group does not take the item no longer blocks the move. If an outer group name or `put` blocked moves in nested areas in 0.1.9, put that rule on the nested areas. An outer area whose group takes the item can still refuse it with `accept`, and a disabled outer area still blocks the move.
- Only the click that follows an activated drag is suppressed. Ordinary clicks, presses below `activationDistance`, keyboard clicks and `element.click()` still run. Capture listeners above the area can still receive the click. This includes every React `onClickCapture` handler, even one on an item, because React runs them from its root.
- If an item click handler uses a flag set at the start of a drag to ignore the click after it, remove the flag from that handler. That click no longer reaches the item, so the flag would swallow the next click, including keyboard clicks and `element.click()`. Handlers that run before the area, such as React `onClickCapture`, still need the flag.
- The drag still restores its own style properties, such as `transform`, `zIndex` and `width`, when `onDragStart`, `onDrag` or `onInsertDragArea` writes them to the dragged item, also through a synchronous render. Values written at another time, such as in `onChange`, are kept. Other properties, such as `opacity`, are never restored; remove them in `onAfterDrag`.
- React, Vue and Svelte validate an `itemKey` change during the update when it produces different item IDs, so a duplicate is reported before the next drag. When the previous `itemKey` was a function, only item objects kept from the previous list are compared; other duplicates are reported to `onError` when the next drag starts. An inline function that returns the same IDs is not treated as a change.
- After the pointer passes an end of the vertical or horizontal list that was the destination, the item can still be dropped at that end within 32 CSS pixels. Farther away, beside the list or over another area nothing changes. Grid areas, `swap` or copying within the source area, reversed or right-to-left lists, lists on several lines or with `flex-wrap: wrap` or `wrap-reverse`, lists without another item that takes up space, lists where an item that is not dragged or the placeholder is `display: inline`, lists where an item that is not dragged is an SVG element, and lists that scroll or clip their content themselves or through a container are also unchanged.
- When a drag enters another area below its `swapThreshold`, the item starts at the pointer position instead of the front of the list.
- Vanilla moves and rollbacks reinsert only the items that moved. If the application changes the item list before a rollback, all items can still be reinserted.
- In React, Vue and Svelte, an item moved to another area is rendered as a new element, so focus and inline styles set on the old element are not carried over.
- The public API and dependencies are unchanged. Applications that used an outer group name or `put` to block nested moves, or their own flag to ignore the click after a drag, need to change as described above.

## 0.1.9

### Highlights

- Fix moved items and their descendants disappearing when a cross-area move rolls back in one tree updated with `updateArea` in React, Vue and Svelte.

### 주요 변경

- React·Vue·Svelte에서 하나의 tree를 영역별 `updateArea`로 갱신할 때, 영역 간 이동을 되돌리면 이동한 항목과 하위 항목이 사라지던 문제를 수정했습니다.

### Behavior and compatibility

- Framework adapters now restore a cross-area move destination-first. Per-area setters are still called the same number of times; only their rollback order changes. Copy, reorder and swap rollbacks keep their order.
- If both restoration setters throw after a move was applied, such as with `state-not-committed`, the destination error is now reported because it occurs first. An error thrown while applying the move, including by `onChange`, is still reported unchanged.
- If the application changes the affected areas, their parents or the moved item's descendants before the rollback, that change or the moved item can still be lost. Prefer applying cross-area tree moves with `applyChange` instead of separate `updateArea` calls. With `applyChange`, the application must restore the tree itself when a move is not committed; see the [nested tree guide](https://github.com/kim1124/comins-sortable/blob/main/docs/user/12-nested-tree.md).
- The guides explain single-update tree moves, `ignore` and `handle` precedence, empty-area thresholds, selection styles and `onError` setup in more detail. The public API and dependencies are unchanged, so no migration is needed.

## 0.1.8

### Highlights

- Improve drag performance on large React, Vue and Svelte lists.
- Preserve the original radio selection during copy and table-row previews.
- Keep application-owned deletions and moves outside the sortable areas during Vanilla rollback.
- Fix two-item direction detection, short-container scrolling and cancellation inside callbacks.

### 주요 변경

- React·Vue·Svelte에서 대량 목록을 드래그할 때 전체 목록을 읽는 횟수를 줄였습니다.
- 복사와 테이블 행 미리보기 중 원본 라디오 선택을 유지합니다.
- Vanilla 롤백 시 앱이 삭제하거나 대상 영역 밖으로 옮긴 항목을 보존합니다.
- 두 항목의 방향 감지, 짧은 영역의 스크롤 방향, 콜백 안에서 취소한 뒤 남는 표시를 수정했습니다.

### Behavior and compatibility

- The npm package includes the English and Korean guides, API reference, Playground notes and release notes under `docs/`.

- Empty destinations respect `emptyInsertThreshold`. Tree moves into a descendant are rejected even when its destination area is empty.
- Cancelling or destroying a scope inside `pull` or `accept` stops feedback creation. A Vue error handler can consume a listener exception. Reject a move with `accept` before changing the model.
- The guides explain when the final input reuses an acceptance result and how list and grid swaps treat whitespace.
- The README animation was recorded with 0.1.7. The public API is unchanged.

## 0.1.7 - 2026-10-25

### Highlights

- Add custom placeholder and drag-overlay content renderers for all four adapters.
- Fix long-lived session history and completed disposer reference retention.
- Suppress incidental text selection during accepted mouse-handle attempts.
- Synchronize README and release documentation automatically on version changes.

### 주요 변경

- 네 어댑터에서 placeholder·드래그 오버레이 내부 콘텐츠를 직접 렌더링할 수 있습니다.
- 장기 세션의 이력 누적과 종료된 disposer의 참조 보유를 수정했습니다.
- 수락한 마우스 핸들 입력 중 의도하지 않은 텍스트 선택 시작을 억제합니다.
- 버전 변경 시 README 상단과 릴리스 문서를 자동으로 동기화합니다.

### Added

- Optional synchronous `placeholder.render` and `dragOverlay.render` content
  renderers across Vanilla, React, Vue and Svelte. Preserve default feedback,
  keep original source ownership, and clean up custom handles on completion,
  cancellation, callback failure and reentrant cancellation.

### Fixed

- Remove unbounded internal session history retained by long-lived sortable scopes.
- Release completed Core and Vanilla area disposer references, including during scope
  destruction. Complete remaining cleanup after synchronous failures while preserving
  renderer error reporting, termination reasons and idempotent disposal.

- Suppress incidental text-selection initiation during accepted explicit mouse
  handle attempts, including the activation threshold. Preserve ordinary body
  selection and existing selection ranges; remove the temporary listener on every
  attempt termination. Native Safari validation remains separate from WebKit.

### Verification and limits

- Native Safari Vue lifecycle investigation attributed the reproduced retained DOM
  to Inspector/Reader ownership; those nodes were collected after disconnection
  and GC. This is not a new Vue adapter fix or a guarantee for every memory path.
- Mid-gesture transform changes remain a known failing diagnostic outside the
  supported static 2D transform cases. 3D, keyboard sorting, framework-specific
  rendering APIs and physical mobile certification remain deferred or excluded.
- Version 0.1.7 completed canonical staging. A subsequent registry check resolves
  0.1.7 as latest; post-publication closure remains unverified. Further publishing
  actions are stopped. See its validation document for evidence and scope.

## 0.1.6 - 2026-10-12

### Fixed

- Use the grabbed card's center for grid insertion and placeholder stability.
  One-cell handle drags no longer require extra rightward travel or insert into
  the previous row. Resolve rounded center ties for both forward and backward
  moves without changing pointer-based area acceptance or swap targets.

- Keep move feedback aligned with viewport pointer coordinates inside
  two-dimensional transformed or fixed-containing-block ancestors, including
  ancestor scrolling. Preserve framework-owned source nodes and restore their
  original styles on completion or cancellation.
- Re-anchor move feedback in the same frame after placeholder relocation changes
  a scaled or rotated ancestor's size and percentage transform origin.
- Fit detached copy/table previews to their actual parent coordinate basis
  when body and source containers use different scales. Prevent inherited CSS
  minimum or maximum dimensions from resizing the viewport snapshot.

### Changed

- Update the development-only source-map-js dependency to 1.2.2 for
  GHSA-68fv-2mgg-jv7q. Runtime dependencies and public exports are unchanged.
- Adopt Vite 8.3.4 with unchanged es2020 Playground target and separate
  TypeScript package build. Lightning CSS 1.33.0 and its eleven platform
  packages have a scoped development-only maintainer approval with exact
  version/source/integrity/license checks; tool code is not distributed.
- Update Playwright to 1.64.0, Svelte to 5.57.2 and reviewed GitHub Actions pins.
- Add cross-adapter geometry, capture-loss termination and repeated
  cancel/drop/nested-remount resource checks.

## 0.1.5 - 2026-10-04

### Fixed

- Remember Vanilla slot boundaries at registration so externally emptying a list
  before its first drop keeps the next inserted item before the pinned footer.
- Infer Vue SFC item keys, item slots, copy callbacks and model updates from
  `modelValue`. Preserve typed `h()` usage and Vue component attributes/instance
  properties. Emit writable array copies so `v-model` also handles rollback
  from readonly or frozen input arrays.
- Avoid layout reads and retained item positions when sorting animation is
  disabled or has zero duration. Reuse IDs collected during registry validation
  within the same read while continuing to validate every later read.

### Changed

- Update the development-only devalue dependency to 5.9.4.
- Validate actual Vue SFC consumers against the packaged declarations and both
  minimum and development Vue versions.
- Add reproducible large-list latency and resource measurements, browser touch
  scenarios for all four adapters, and text-selection restoration checks.
- Run browser and performance CI for dependency manifest/lockfile changes and
  build fresh package output before performance verification.
- Streamline the README around installation, adapter choice and focused guides.

## 0.1.4 - 2026-10-02

### Fixed

- Reject a drop with `state-not-committed` when the source or destination item
  order, IDs, or item elements changed since drag activation. Preserve external
  source changes during cancellation instead of reinserting stale elements.
- Update multi-selection only after a successful commit, preserving selection
  and range anchors when a transfer is rejected or its change callback throws.
- Respect effective `contenteditable` state for default drag activation,
  including empty values, `plaintext-only`, inheritance, and non-editable
  descendants. Explicit handles and custom `ignore` selectors retain priority.

## 0.1.3 - 2026-09-22

### Fixed

- Preserve the known footer boundary when a populated list becomes empty, so
  insertion feedback and Vanilla transfers return between its fixed slots.
  Keep React header/footer DOM stable when the item count changes.
- Refresh Vanilla Playground item counts after transfers, including emptying
  and refilling a list.

- Replace the previous multi-selection class when `selectedClass` changes and
  remove selection markers, selected IDs, and range anchors when an area is
  unregistered or its scope is destroyed.
- Scale auto-scroll by elapsed time to retain consistent speed across display
  refresh rates, avoid extra movement from duplicate callbacks, and limit
  catch-up after a delayed frame.
- Support negative horizontal scroll offsets in RTL containers and pages.
- Clear multi-selection and range anchors when resetting the React, Vue, and
  Svelte Playground examples, matching the Vanilla reset behavior.
- Hide insertion feedback when no valid drop destination exists while retaining
  the move placeholder's layout space, then restore feedback on reentry without
  shrinking the scroll range.

- Update live Playground labels when switching languages without resetting list
  order or selection. Correct the modifier-copy title to Alt/Option.

### Changed

- Compare handle, title-only, and whole-card activation in Drag start areas,
  preserving the default handle and body-text selection in other examples.
- Expand Drop feedback styles with two lists, acceptance and style controls,
  and CSS showing separate insertion and rejection feedback.
- Clarify sorting animation and custom-container example names and structures;
  correct the border shorthand in both Placeholder guides.

- Remove the decorative color stripe from Playground cards while preserving
  drag handles and body-text selection.
- Rename the nested controlled and tree examples to Per-list state control and
  Subtree movement. Add initial structure diagrams and bilingual steps that
  explain expected outcomes and shared behavior.

- Resolve Playground descriptions and API labels per adapter, distinguishing
  Vanilla DOM updates from framework array state and direct DOM hosts from
  React/Vue component hosts.
- Show correctly named source files, helper dependencies, and a route-specific
  entry in View code, using public package imports and explicit build prerequisites.

### Documentation

- Focus the README on usage and examples, remove fixed current-version prose,
  and add npm search keywords and a description covering all four adapters.
- Explain Playground selection resets and invalid-destination feedback in the
  English and Korean guides. Link the latest local validation separately from
  earlier artifact, native Safari, and GIF capture records.
- Refresh the Playground GIF on 2026-09-22 from the current working source:
  empty-slot return, drag start areas, accepted/rejected CSS feedback, per-list
  state updates, and subtree movement. Align the README and both guide languages
  with these scenes and the current names.
- Use an absolute repository asset URL for the README logo so npm rendering
  does not depend on the unpublished `example/` directory.

### Known issue

- Native Safari 26.6.2 can retain body-text selection after a title-only drag
  in the React Playground. Reordering succeeds; the selection issue remains open.
  See the handle guide and the current verification record.

## 0.1.2 - 2026-09-11

### Added

- Add a bilingual public API reference derived from every supported package
  entry point and link it from the repository documentation index.
- Add a Chromium performance gate that executes all 25 React Playground
  features twice and samples JS Heap, DOM Nodes, and Event Listeners after
  forced garbage collection.
- Add complete Playground route-mount coverage for all 25 routes across the
  Vanilla, React, Vue, and Svelte adapters.
- Add modifier multi-selection with ordered group moves, configurable threshold
  activation, two-dimensional grid collision, and target-swap behavior to Core,
  every framework adapter, and the Playground.

### Fixed

- Prevent native text dragging from interrupting an accepted sortable mouse
  gesture, while retaining normal text selection, focus, and native dragging
  outside the gesture.
- Resolve the final drop position when a single pointer-move frame activated
  the drag but no further movement occurred before release.
- Apply handle/ignore input boundaries before multi-selection and honor explicit
  button handles when suppressing Ctrl context menus.
- Preserve selection on secondary mouse buttons and suppress Ctrl context menus
  only on enabled multi-select items, keeping ordinary context menus available.
- Register React and Vue hosts after subtree DOM replacement and parent props
  updates, so moving a nested subtree cannot reuse an old area registration.
- Evaluate relative item selectors in their registered area for slot rejection,
  swap targets, and trailing insertion boundaries.
- Validate Vanilla copies against the destination selector and item ID after
  insertion, rolling back invalid copies before notifying consumer changes.
- Refresh collision geometry after external page or ancestor scrolling, including
  stationary pointers and immediate drops, and release scroll listeners with the
  drag session without duplicating auto-scroll frames.
- Keep copy sources rendered in place while a separate inert drag preview and
  destination placeholder communicate the pending copy.
- Scroll an opened Playground source panel into the viewport so View Code has
  an immediate visible result.
- Resolve browser-rounded target-midpoint drops from primary-axis movement
  intent.
- Commit the final coalesced pointer position before a quick release so fast
  drags do not resolve against a stale destination.
- Reject non-sortable host siblings as drop positions and expose temporary
  red warning feedback for rejected targets and drag previews.
- Reset the Accept/Reject control state when Playground data resets or a demo
  runtime remounts so the visible toggle and adapter behavior cannot diverge.
- Preserve each node's current descendants while Tree API areas apply
  sequential cross-area updates, preventing stale parent snapshots from
  duplicating a child when it moves back to an ancestor area.
- Expose the internally mounted Playground route to prevent tests and tooling
  from acting on a stale runtime during asynchronous adapter transitions.
- Keep a grid destination stable while the pointer remains over its placeholder
  and use a non-displacing target highlight for swap feedback.

### Changed

- Use handles throughout the Playground so card text remains selectable before
  and after sorting. Limit text-selection suppression to active drags and clear
  it on completion, cancellation, or runtime replacement.
- Order the Playground menus as Swap, Grid, and the new Swap Grid example.
- Explain sorting thresholds with a live shaded target region and replace the
  Tree demo's flat projection with a three-level tree that preserves subtrees.
- Remove the table-row and table-column Playground routes and their demo-only
  adapter rendering after repeated interactive reliability failures.
- Replace the former multi-transition demo with modifier-based multi-drag and
  add Thresholds, Grid, and Swap routes, raising current parity to 18 examples.

### Documentation

- Refresh the Playground GIF with current handle-based transfer, multi-drag,
  Swap Grid, and subtree movement captured from the running React example.
- Align English and Korean guides with the candidate version, selectable card
  text, current host/slot examples, and the distinct grid/swap behaviors.
- Record merged-runtime CI and the actual Safari mouse/keyboard verification
  scope, while keeping historical investigations and npm publication separate.
- Clarify the consumer component Host, nested parent/child, empty destination,
  and non-sortable slot differences directly in the Playground descriptions.
- Synchronize README release-candidate, route-count, optional-peer, local demo,
  and public API claims with the package and source manifests.
- Record the Chrome DevTools and clean-Chromium performance procedure, results,
  thresholds, and measurement-tool caveats for the 0.1.2 candidate.

## 0.1.1 - 2026-08-30

### Added

- Official framework-neutral `createSortableTree` API for area discovery,
  immutable area replacement, and enhanced-change folding.
- Consumer-customizable placeholder classes and CSS variables, plus an optional
  reduced-motion-aware `skeleton` drag-feedback preset.
- Tree, Custom Placeholder, and Skeleton Placeholder Playground routes for all
  four adapters.

### Changed

- The Playground now exposes 23 routes while keeping the 17-route desktop
  parity count unchanged.

### Security

- Require an exact provider-managed npm service name and email for the
  authenticated bootstrap profile and current registry maintainer.
- Verify exact maintainer and direct-publisher metadata for an interactive
  bootstrap without weakening trusted-publisher checks for later releases.
- Verify trusted publisher and person metadata for an exact published version.
- Block release automation when any reachable Git commit contains a non-public
  author or committer identity.

### Documentation

- Add a first-party Playground GIF captured from the live React two-list
  example and list the implementation stack without remote badge services.

## 0.1.0 - Withdrawn 2026-08-28

Version `0.1.0` was withdrawn after an npm public identity metadata incident and
cannot be reused.

### Added

- Initial public package boundary with exact ESM exports for the Core and the
  Vanilla, React, Vue, and Svelte adapters.
- Framework-neutral FLIP layout animation with reduced-motion handling and
  resize or scroll invalidation.
- Custom area hosts and explicit rendered-item discovery for table rows,
  table columns, component hosts, and header or footer siblings.
- Nested sortable metadata, descendant-cycle rejection, and controlled nested
  updates across Vanilla, React, Vue, and Svelte.
- All 17 planned Vue.Draggable parity examples in the four-adapter Playground.

### Changed

- Simplified the Playground navigation and workspace, and introduced the
  shared square `co` brand mark.
- `SortableScope` optionally exposes, and the Vanilla facade guarantees,
  `refreshArea(areaId)` for programmatic layout changes.
- Area options accept `animation` and `parent` metadata, and rejected nested
  cycles report the `nested-cycle` reason.
