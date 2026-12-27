import { createAutoScroller } from './auto-scroll.js';
import { createLayoutAnimator, normalizeAnimation } from './animation.js';
import type { SortableLayoutAnimator } from './animation.js';
import {
  findAreaAtPoint,
  gridInsertionIndex,
  insertionIndex,
  thresholdInsertionIndex,
} from './collision.js';
import { SortableError } from './errors.js';
import { disposeOnce, runCleanups } from './dispose-once.js';
import { createFeedback } from './feedback.js';
import { itemBoundary } from './item-boundary.js';
import { isBatchedItemIdReader, itemIdReaderForPass } from './item-id-reader.js';
import {
  GeometryCache,
  resolveDirection,
} from './geometry.js';
import type {
  AreaGeometry,
  GeometryTarget,
  ItemGeometry,
  RectSnapshot,
  Point,
} from './geometry.js';
import {
  buildCopyChange,
  buildMultiReorderChange,
  buildMultiTransferChange,
  buildReorderChange,
  buildSwapChange,
  buildTransferChange,
} from './operations.js';
import {
  createBrowserPlatform,
} from './platform.js';
import type { SortablePlatform } from './platform.js';
import {
  allowsPointerTarget,
  createPointerSensor,
} from './pointer.js';
import type {
  PointerInput,
  PointerSensor,
} from './pointer.js';
import {
  AreaRegistry,
} from './registry.js';
import type { RegisteredArea } from './registry.js';
import {
  SessionMachine,
} from './session.js';
import type {
  ActiveSession,
  PendingSession,
} from './session.js';
import type {
  AfterDragReason,
  AfterDragResult,
  CopyItemContext,
  DragContext,
  PointerSnapshot,
  SortableAreaOptions,
  SortableAreaPatch,
  SortableAnimation,
  SortableChange,
  SortableDirection,
  SortableId,
  SortableLocation,
  SortableParentLocation,
  SortablePlaceholderOptions,
  SortableDragOverlayOptions,
  SortableScope,
  SortableScopeOptions,
  SortableTransferMode,
} from './model.js';
import type { SortableFeedback } from './feedback.js';

interface NormalizedAreaOptions {
  areaId: string;
  group: string;
  item: string;
  getItemId(element: Element): SortableId;
  direction: SortableDirection;
  disabled: boolean;
  handle?: string;
  ignore?: string;
  activationDistance: number;
  emptyInsertThreshold: number;
  swapThreshold?: number;
  invertSwap: boolean;
  swap: boolean;
  multiDrag: boolean;
  selectedClass: string;
  autoScroll: boolean;
  animation: SortableAnimation;
  placeholder: SortablePlaceholderOptions;
  dragOverlay?: SortableDragOverlayOptions;
  parent?: SortableParentLocation;
  accept(context: DragContext): boolean;
  pull(context: DragContext): false | SortableTransferMode;
  put(context: DragContext, sourceGroup: string): boolean;
  prepareCopy?: (context: CopyItemContext) => SortableId;
}

interface ScopeArea {
  element: Element;
  itemBoundary: Element | null;
  options: NormalizedAreaOptions;
  rawOptions: SortableAreaOptions;
  registered: RegisteredArea;
  disposeRegistry(): void;
  dispose(): void;
  pointerDown: EventListener;
  contextMenu: EventListener;
  press: EventListener;
  pressEnd: EventListener;
  keyPress: EventListener;
  click: EventListener;
  hadAreaAttribute: boolean;
  areaAttribute: string | null;
  animator: SortableLayoutAnimator;
  disposed: boolean;
}

/** How long after a drop the browser may still deliver the click of the same gesture. */
const DRAG_CLICK_WINDOW = 100;
// How far, in CSS pixels, the pointer can pass an end of a list and still drop there.
const LIST_END_DISTANCE = 32;

type RejectionReason = 'disabled' | 'not-accepted' | 'nested-cycle';

interface ActiveDrag {
  gridOffset: Point;
  sourceDirection: ReturnType<typeof resolveDirection>;
  areaSnapshots: ReadonlyMap<ScopeArea, { elements: readonly Element[]; ids: readonly SortableId[] }>;
  sourceArea: ScopeArea;
  sourceElement: Element;
  sourceElements: readonly Element[];
  itemId: SortableId;
  itemIds: readonly SortableId[];
  sourceIndex: number;
  context: DragContext;
  feedback: SortableFeedback | null;
  lastRejection: RejectionReason | null;
  rejectionTarget: Element | null;
  swapTarget: Element | null;
  overArea: ScopeArea | null;
  transferMode: false | SortableTransferMode;
}

interface LocatedDestination {
  area: ScopeArea;
  location: SortableLocation;
  before: Element | null;
}

interface Attempt {
  area: ScopeArea;
  sourceElement: Element;
  sensor: PointerSensor;
}

let scopeSequence = 0;

export function createSortableScope(
  options: SortableScopeOptions = {},
): SortableScope {
  return createScopeWithVerificationFrames(options, 1);
}

/** Internal adapter factory; framework renderers commit after the browser's next frame. */
export function createSortableScopeForFramework(
  options: SortableScopeOptions = {},
): SortableScope {
  return createScopeWithVerificationFrames(options, 2);
}

function createScopeWithVerificationFrames(
  options: SortableScopeOptions,
  verificationFrames: number,
): SortableScope {
  let internal: SortableScope | null = null;
  let destroyed = false;

  const requireInternal = (): SortableScope => {
    if (internal === null) {
      throw new SortableError('INVALID_ELEMENT');
    }
    return internal;
  };

  return {
    registerArea(element, areaOptions) {
      if (destroyed) {
        throw new SortableError('INVALID_OPTION');
      }
      if (internal !== null) {
        return internal.registerArea(element, areaOptions);
      }
      const candidate = createSortableScopeInternal(
        options,
        createBrowserPlatform(element),
        verificationFrames,
      );
      try {
        const unregister = candidate.registerArea(element, areaOptions);
        internal = candidate;
        return unregister;
      } catch (error) {
        candidate.destroy();
        throw error;
      }
    },
    updateArea(areaId, patch) {
      requireInternal().updateArea(areaId, patch);
    },
    refreshArea(areaId) {
      requireInternal().refreshArea?.(areaId);
    },
    cancel() {
      internal?.cancel();
    },
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      try {
        internal?.destroy();
      } finally {
        internal = null;
      }
    },
  };
}

export function createSortableScopeInternal(
  options: SortableScopeOptions,
  platform: SortablePlatform,
  verificationFrames = 1,
): SortableScope {
  const defaultGroup = `comins-sortable-scope-${++scopeSequence}`;
  const registry = new AreaRegistry();
  const geometry = new GeometryCache();
  const session = new SessionMachine();
  const autoScroller = createAutoScroller(platform);
  const areas = new Map<string, ScopeArea>();
  const selections = new Map<string, Set<SortableId>>();
  const selectionAnchors = new Map<string, SortableId>();
  let attempt: Attempt | null = null;
  let active: ActiveDrag | null = null;
  let verificationFrame: number | null = null;
  let autoScrollFrame: number | null = null;
  const scrollPositions = new Map<Element | Window, Point>();
  let observingScroll = false;
  const geometryKeys = new WeakMap<Element, string>();
  let geometrySequence = 0;
  let destroyed = false;

  const geometryTarget = (element: Element): GeometryTarget => {
    let key = geometryKeys.get(element);
    if (key === undefined) {
      key = `element-${++geometrySequence}`;
      geometryKeys.set(element, key);
    }
    return { key, element };
  };

  const areaTargets = (area: ScopeArea): GeometryTarget[] => [
    geometryTarget(area.element),
    ...directItems(area).map(geometryTarget),
  ];

  const allTargets = (): GeometryTarget[] => [...areas.values()]
    .filter((area) => !area.disposed)
    .flatMap(areaTargets);

  const rectFor = (element: Element): RectSnapshot => {
    const target = geometryTarget(element);
    let rect = geometry.snapshot(target.key);
    if (rect === undefined) {
      geometry.refreshAtAreaEntry(target);
      rect = geometry.snapshot(target.key);
    }
    if (rect === undefined) {
      throw new SortableError('INVALID_ELEMENT');
    }
    return rect;
  };

  const invalidateTargets = (
    targets: readonly GeometryTarget[],
    reason: 'scroll' | 'framework' | 'placeholder',
  ): void => {
    const keys = targets.map((target) => target.key);
    if (reason === 'scroll') {
      geometry.invalidateForScroll(keys);
    } else if (reason === 'framework') {
      geometry.invalidateForFrameworkUpdate(keys);
    } else {
      geometry.invalidateForPlaceholderMove(keys);
    }
  };

  const scrollPosition = (target: Element | Window): Point => {
    if (target === platform.window) {
      return { x: platform.window.scrollX, y: platform.window.scrollY };
    }
    const element = target as Element;
    return { x: element.scrollLeft ?? 0, y: element.scrollTop ?? 0 };
  };

  const trackScrollParents = (element: Element): void => {
    let current: Element | null = element;
    while (current !== null) {
      if (!scrollPositions.has(current)) scrollPositions.set(current, scrollPosition(current));
      current = current.parentElement;
    }
  };

  const rememberScrollPositions = (): void => {
    for (const target of scrollPositions.keys()) scrollPositions.set(target, scrollPosition(target));
  };

  const refreshScrolledGeometry = (): boolean => {
    let changed = false;
    for (const [target, previous] of scrollPositions) {
      const current = scrollPosition(target);
      if (current.x !== previous.x || current.y !== previous.y) {
        changed = true;
        scrollPositions.set(target, current);
      }
    }
    if (changed) {
      // A scrolled ancestor can also move sticky hosts outside its item subtree.
      invalidateTargets(allTargets(), 'scroll');
      for (const area of areas.values()) area.animator.cancel(true);
    }
    return changed;
  };

  const onScroll = (): void => {
    if (active === null || session.state.status !== 'dragging') return;
    if (refreshScrolledGeometry()) attempt?.sensor.refresh();
  };

  const observeScroll = (): void => {
    scrollPositions.set(platform.window, scrollPosition(platform.window));
    for (const area of areas.values()) trackScrollParents(area.element);
    platform.window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    observingScroll = true;
  };

  const stopObservingScroll = (): void => {
    const wasObserving = observingScroll;
    observingScroll = false;
    try {
      if (wasObserving) platform.window.removeEventListener('scroll', onScroll, true);
    } finally {
      scrollPositions.clear();
    }
  };

  const report = (error: unknown): void => {
    if (options.onError === undefined) {
      platform.report(error);
      return;
    }
    try {
      options.onError(error);
    } catch (handlerError) {
      platform.report(handlerError);
    }
  };

  const stopAutoScroll = (): void => {
    if (autoScrollFrame === null) {
      return;
    }
    const frame = autoScrollFrame;
    autoScrollFrame = null;
    platform.cancelFrame(frame);
  };

  const sensorPlatform: SortablePlatform = {
    document: platform.document,
    window: platform.window,
    elementsFromPoint: (x, y) => platform.elementsFromPoint(x, y),
    requestFrame: (callback) => platform.requestFrame(callback),
    cancelFrame: (id) => platform.cancelFrame(id),
    report,
  };

  // The browser can end a drag with a click on the dragged item. A number is the time of
  // the release that this click follows. `held` means that the drag ended first, for
  // example with Escape; without a release in an area no click of the drag can reach one.
  let dragClick: 'held' | number | null = null;
  let dragPointerId: number | null = null;
  let otherPointerId: number | null = null;
  let releasedPointerId: number | null = null;

  const forgetDragClick = (event: PointerEvent): void => {
    if (event.pointerId !== dragPointerId) otherPointerId = event.pointerId;
    else if (attempt === null) otherPointerId = null;
    // `active` outlives the drop until the change is verified, so ask the sensor instead.
    if (attempt !== null) return;
    // After Escape the pointer of the drag can still be down while another one is pressed.
    if (dragClick !== 'held' || event.pointerId === dragPointerId) dragClick = null;
  };

  const forgetDragClickOnKey = (event: KeyboardEvent): void => {
    // Enter clicks when it goes down. Space clicks when it goes up, and it can go down
    // before the drag ends.
    const clicks = event.key === (event.type === 'keyup' ? ' ' : 'Enter');
    if (attempt === null && dragClick !== 'held' && clicks) {
      dragClick = null;
    }
  };

  const releaseHeldDragClick = (event: PointerEvent): void => {
    // This runs before the sensor sees the release, which can still cancel the drag.
    if (attempt !== null) releasedPointerId = event.pointerId;
    else if (dragClick === 'held' && event.pointerId === dragPointerId) {
      dragClick = platform.window.performance.now();
    }
  };

  const suppressDragClick = (event: MouseEvent): void => {
    // Scripted clicks are untrusted. A click count of 0 does not identify a keyboard
    // click, because the platform can reset the count when the mouse moved.
    if (dragClick === null || event.isTrusted === false) return;
    // The click of the drag comes after its release. Until then other clicks just run.
    if (attempt !== null || dragClick === 'held') return;
    // Browsers do not reliably give a click the pointer ID of its press, so only a
    // pointer that was really pressed next to the one of the drag identifies another click.
    if (otherPointerId !== null && (event as Partial<PointerEvent>).pointerId === otherPointerId) return;
    const endedAt = dragClick;
    dragClick = null;
    if (event.timeStamp - endedAt > DRAG_CLICK_WINDOW) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const finish = (
    reason: AfterDragReason,
    change?: SortableChange,
    error?: unknown,
  ): void => {
    const finishing = active;
    if (finishing === null) {
      if (error !== undefined) {
        report(error);
      }
      return;
    }
    // 사용자 callback보다 먼저 종료를 표시하고, 일부 정리가 실패해도 나머지를 실행한다.
    active = null;
    const animatedAreas = new Set<ScopeArea>([
      finishing.sourceArea,
      ...(finishing.overArea === null ? [] : [finishing.overArea]),
    ]);
    let feedbackFailed = false;
    let feedbackError: unknown;
    runCleanups([
      stopAutoScroll,
      () => autoScroller.reset(),
      stopObservingScroll,
      () => geometry.clear(),
      () => {
        const frame = verificationFrame;
        verificationFrame = null;
        if (frame !== null) platform.cancelFrame(frame);
      },
      () => finishing.overArea?.element.removeAttribute('data-comins-sortable-over'),
      () => finishing.rejectionTarget?.removeAttribute('data-comins-sortable-rejection'),
      () => finishing.swapTarget?.removeAttribute('data-comins-sortable-swap-target'),
      () => finishing.feedback?.setRejection(null),
      () => {
        try {
          if (reason === 'drop'
            || (session.state.status === 'dragging' && !areaUnchanged(finishing, finishing.sourceArea))) {
            finishing.feedback?.destroy();
          } else {
            // 외부 소유자가 교체한 DOM을 재삽입하지 않고 기존 복원 계약을 유지한다.
            finishing.feedback?.rollback();
          }
        } catch (caught) {
          // renderer 해제 오류는 기존 소비자 callback 계약에 따라 onError로 보고한다.
          feedbackFailed = true;
          feedbackError = caught;
          reason = 'error';
        }
      },
      () => {
        try {
          runCleanups([...animatedAreas].map((area) => () => {
            if (reason === 'drop') area.animator.play();
            else area.animator.cancel(true);
          }));
        } catch (caught) {
          reason = 'error';
          runCleanups([
            () => { throw caught; },
            ...[...animatedAreas].map((area) => () => area.animator.cancel(true)),
          ]);
        }
      },
      () => {
        if (session.state.status === 'dragging') {
          session.cancel(reason);
          session.finish();
        } else if (session.state.status === 'committing' || session.state.status === 'cancelling') {
          session.finish();
        }
      },
      () => {
        const result: AfterDragResult = {
          status: resultStatus(reason),
          reason,
          ...(reason === 'drop' && change !== undefined ? { change } : {}),
        };
        try {
          options.onAfterDrag?.(result);
        } catch (afterError) {
          report(afterError);
        }
      },
      () => { if (feedbackFailed) report(feedbackError); },
      () => { if (error !== undefined) report(error); },
    ]);
  };

  const verifyCommit = (change: SortableChange): void => {
    const verifyAfter = (remainingFrames: number): void => {
      verificationFrame = platform.requestFrame(() => {
        if (remainingFrames > 1) {
          verifyAfter(remainingFrames - 1);
          return;
        }
        verificationFrame = null;
        try {
          const committed = change.orders.every((order) => arraysEqual(
            registry.itemIds(order.areaId),
            order.itemIds,
          ));
          if (committed) {
            updateSelectionAfterChange(change);
            syncAllSelections();
          }
          finish(committed ? 'drop' : 'state-not-committed', change);
        } catch (error) {
          finish('error', undefined, error);
        }
      });
    };
    verifyAfter(verificationFrames);
  };

  const release = (pointer: PointerSnapshot): void => {
    stopAutoScroll();
    // Native scroll notifications can arrive after pointerup. Compare offsets
    // before committing, using the release coordinates and no extra auto-scroll.
    try {
      if (refreshScrolledGeometry()) move(pointer, false);
    } catch (error) {
      finish('error', undefined, error);
      return;
    }
    stopObservingScroll();
    const dragging = active;
    if (dragging === null) {
      return;
    }
    dragging.feedback?.rememberFocus();
    const destination = dragging.context.destination;
    if (destination === null) {
      finish(dragging.lastRejection ?? 'outside');
      return;
    }

    try {
      const destinationArea = areas.get(destination.areaId);
      if (!areaUnchanged(dragging, dragging.sourceArea)
        || destinationArea === undefined || !areaUnchanged(dragging, destinationArea)) {
        finish('state-not-committed');
        return;
      }
      const sourceIds = registry.itemIds(dragging.sourceArea.options.areaId);
      let change: SortableChange | null;
      if (
        dragging.sourceArea.options.swap
        && destination.areaId === dragging.sourceArea.options.areaId
      ) {
        change = buildSwapChange(
          sourceIds,
          { areaId: dragging.sourceArea.options.areaId, index: dragging.sourceIndex },
          destination,
        );
      } else if (
        dragging.itemIds.length > 1
        && destination.areaId === dragging.sourceArea.options.areaId
      ) {
        change = buildMultiReorderChange(
          sourceIds,
          dragging.itemIds,
          { areaId: dragging.sourceArea.options.areaId, index: dragging.sourceIndex },
          destination,
        );
      } else if (
        dragging.itemIds.length > 1
        && dragging.transferMode !== 'copy'
      ) {
        change = buildMultiTransferChange(
          sourceIds,
          registry.itemIds(destination.areaId),
          dragging.itemIds,
          { areaId: dragging.sourceArea.options.areaId, index: dragging.sourceIndex },
          destination,
        );
      } else if (destination.areaId === dragging.sourceArea.options.areaId) {
        change = buildReorderChange(
          sourceIds,
          { areaId: dragging.sourceArea.options.areaId, index: dragging.sourceIndex },
          destination,
        );
      } else if (dragging.transferMode === 'copy') {
        const destinationArea = areas.get(destination.areaId);
        const prepareCopy = dragging.sourceArea.options.prepareCopy;
        if (destinationArea === undefined || prepareCopy === undefined) {
          throw new SortableError('INVALID_OPTION');
        }
        const copyContext: CopyItemContext = {
          ...dragging.context,
          destination,
        };
        const copiedItemId = prepareCopy(copyContext);
        if (typeof copiedItemId !== 'string' && typeof copiedItemId !== 'number') {
          throw new SortableError('MISSING_ITEM_ID');
        }
        if (
          registry.hasItemIdInGroup(dragging.sourceArea.options.group, copiedItemId)
          || (
            destinationArea.options.group !== dragging.sourceArea.options.group
            && registry.hasItemIdInGroup(destinationArea.options.group, copiedItemId)
          )
        ) {
          throw new SortableError('DUPLICATE_ITEM_ID');
        }
        change = buildCopyChange(
          sourceIds,
          registry.itemIds(destination.areaId),
          { areaId: dragging.sourceArea.options.areaId, index: dragging.sourceIndex },
          destination,
          copiedItemId,
        );
      } else {
        change = buildTransferChange(
          sourceIds,
          registry.itemIds(destination.areaId),
          { areaId: dragging.sourceArea.options.areaId, index: dragging.sourceIndex },
          destination,
        );
      }
      if (change === null) {
        finish('drop');
        return;
      }
      session.commit(change);
      options.onChange?.(change);
      if (active === dragging) verifyCommit(change);
    } catch (error) {
      finish('error', undefined, error);
    }
  };

  const move = (pointer: PointerSnapshot, allowAutoScroll = true): void => {
    stopAutoScroll();
    const dragging = active;
    if (dragging === null || session.state.status !== 'dragging') {
      return;
    }
    refreshScrolledGeometry();
    dragging.feedback?.move(pointer);
    // A descendant can opt back into pointer events and stay under the pointer.
    // The moved item is never its own destination; a copy source stays in its list.
    const hitTest = (): readonly Element[] => {
      const found = platform.elementsFromPoint(pointer.clientX, pointer.clientY);
      return dragging.transferMode === 'copy'
        ? found
        : found.filter((element) => !dragging.sourceElement.contains(element));
    };
    let hits = hitTest();
    const targets = allTargets();
    geometry.refreshDirty(targets);
    const scrolled = autoScroller.step({
      enabled: allowAutoScroll && dragging.sourceArea.options.autoScroll,
      point: { x: pointer.clientX, y: pointer.clientY },
      hitChain: hits,
    });
    if (scrolled !== null) {
      const affected = scrolled === platform.window
        ? targets
        : targets.filter((target) => (
          target.element === scrolled
          || (scrolled as Element).contains(target.element)
        ));
      invalidateTargets(affected, 'scroll');
      for (const area of areas.values()) {
        if (affected.some((target) => target.element === area.element)) {
          area.animator.cancel(true);
        }
      }
      geometry.refreshDirty(affected);
      // Consume our own scroll before its asynchronous native notification.
      rememberScrollPositions();
      hits = hitTest();
      autoScrollFrame = platform.requestFrame(() => {
        autoScrollFrame = null;
        const current = active;
        if (current === null || session.state.status !== 'dragging') {
          return;
        }
        try {
          move(current.context.pointer);
        } catch (error) {
          if (attempt !== null) {
            attempt.sensor.cancel('error');
            report(error);
          } else {
            finish('error', undefined, error);
          }
        }
      });
    }
    for (const candidate of uniqueAreasFromHits(hits, registry, areas)) {
      if (candidate !== dragging.overArea) {
        for (const target of areaTargets(candidate)) {
          geometry.refreshAtAreaEntry(target);
        }
      }
    }
    const previousDestination = dragging.context.destination;
    const previousArea = dragging.overArea;
    const located = locateDestination(
      dragging,
      pointer,
      hits,
      areas,
      registry,
      rectFor,
      platform.window,
    );
    if (active !== dragging) return;
    if (dragging.rejectionTarget !== null) {
      dragging.rejectionTarget.removeAttribute('data-comins-sortable-rejection');
    }
    dragging.rejectionTarget = located.rejectionTarget ?? null;
    if (dragging.rejectionTarget !== null && located.rejection !== null) {
      dragging.rejectionTarget.setAttribute(
        'data-comins-sortable-rejection',
        located.rejection,
      );
    }
    dragging.feedback?.setRejection(located.rejection);
    dragging.lastRejection = located.rejection;
    dragging.context = {
      ...dragging.context,
      pointer,
      destination: located.destination?.location ?? null,
    };
    dragging.feedback?.setVisible(located.destination !== undefined);
    dragging.feedback?.update?.({
      itemId: dragging.itemId,
      itemIds: dragging.itemIds,
      source: dragging.context.source,
      mode: dragging.transferMode === 'copy' ? 'copy' : 'move',
      destination: dragging.context.destination,
      rejection: dragging.lastRejection,
    });
    if (active !== dragging) return;

    if (options.onDrag !== undefined) {
      dragging.feedback?.runCallback(() => options.onDrag?.(dragging.context));
    }
    if (active !== dragging) return;
    if (!locationsEqual(previousDestination, dragging.context.destination)) {
      if (dragging.overArea !== null) {
        dragging.overArea.element.removeAttribute('data-comins-sortable-over');
      }
      dragging.overArea = located.destination?.area ?? null;
      if (located.destination !== undefined) {
        located.destination.area.element.setAttribute('data-comins-sortable-over', '');
        if (
          dragging.transferMode === 'copy'
          && located.destination.area === dragging.sourceArea
        ) {
          dragging.feedback?.clear();
        } else if (
          dragging.sourceArea.options.swap
          && located.destination.area === dragging.sourceArea
        ) {
          dragging.swapTarget?.removeAttribute('data-comins-sortable-swap-target');
          dragging.swapTarget = located.destination.before;
          dragging.swapTarget?.setAttribute('data-comins-sortable-swap-target', '');
        } else {
          dragging.feedback?.place(
            located.destination.area.element,
            located.destination.before,
          );
        }
        const affectedAreas = new Set<ScopeArea>([
          dragging.sourceArea,
          located.destination.area,
          ...(previousArea === null ? [] : [previousArea]),
        ]);
        invalidateTargets([...affectedAreas].flatMap(areaTargets), 'placeholder');
        for (const area of affectedAreas) area.animator.play();
        // Moving the spacer can resize a transformed ancestor and shift its
        // percentage transform origin. Re-anchor within this same frame.
        dragging.feedback?.move(pointer);
        const insertContext = {
          ...dragging.context,
          previousDestination,
          destination: located.destination.location,
        };
        dragging.feedback?.runCallback(() => options.onInsertDragArea?.(insertContext));
      } else if (dragging.transferMode === 'copy') {
        dragging.feedback?.clear();
      }
    }
  };

  const activate = (
    area: ScopeArea,
    sourceElement: Element,
    pointer: PointerSnapshot,
    afterSensor: (callback: (() => void) | null) => void,
  ): boolean => {
    try {
      registry.itemIds(area.options.areaId);
      const areaSnapshots = new Map([...areas.values()].map((candidate) => {
        const elements = directItems(candidate);
        return [candidate, { elements, ids: elements.map(itemIdReaderForPass(candidate.options)) }] as const;
      }));
      const snapshot = areaSnapshots.get(area);
      const sourceIndex = snapshot?.elements.indexOf(sourceElement) ?? -1;
      if (snapshot === undefined || sourceIndex === -1) {
        throw new SortableError('INVALID_ELEMENT');
      }
      const { elements, ids } = snapshot;
      const itemId = ids[sourceIndex];
      if (itemId === undefined || itemId === null) {
        throw new SortableError('MISSING_ITEM_ID');
      }
      const selectedIds = area.options.multiDrag
        ? orderedSelectedIds(area, ids, itemId)
        : [itemId];
      const selectedIdSet = new Set(selectedIds);
      const sourceElements = elements.filter((_, index) => selectedIdSet.has(ids[index]!));
      const destinationIndex = selectedIds.length > 1
        ? ids.slice(0, sourceIndex).filter((id) => !selectedIdSet.has(id)).length
        : sourceIndex;
      const context: DragContext = {
        itemId,
        source: { areaId: area.options.areaId, index: sourceIndex },
        destination: { areaId: area.options.areaId, index: destinationIndex },
        pointer,
      };
      const pendingState = session.state;
      if (pendingState.status !== 'pending') {
        throw new SortableError('INVALID_OPTION');
      }
      const activeSession: ActiveSession = {
        pointerId: pendingState.value.pointerId,
        pointerType: pointer.type,
        itemId,
        source: context.source,
        origin: pendingState.value.origin,
        pointer,
        destination: context.destination,
      };

      if (area.options.disabled) {
        session.activate(activeSession);
        active = {
          gridOffset: { x: 0, y: 0 },
          sourceDirection: resolveDirection(area.options.direction, []),
          areaSnapshots,
          sourceArea: area,
          sourceElement,
          sourceElements: [sourceElement],
          itemId,
          itemIds: [itemId],
          sourceIndex,
          context,
          feedback: null,
          lastRejection: 'disabled',
          rejectionTarget: null,
          swapTarget: null,
          overArea: null,
          transferMode: false,
        };
        afterSensor(() => finish('disabled'));
        return false;
      }

      let beforeResult: boolean | void;
      try {
        beforeResult = options.onBeforeDragStart?.(context);
      } catch (error) {
        session.abandon();
        afterSensor(() => report(error));
        return false;
      }
      if (destroyed || area.disposed || session.state.status !== 'pending') return false;
      if (beforeResult === false) {
        session.abandon();
        return false;
      }

      const transferMode = area.options.pull(context);
      if (destroyed || area.disposed || session.state.status !== 'pending') return false;
      if (
        transferMode !== false
        && transferMode !== 'move'
        && transferMode !== 'copy'
      ) {
        throw new SortableError('INVALID_OPTION');
      }

      const parent = sourceElement.parentElement;
      if (parent === null) {
        throw new SortableError('INVALID_ELEMENT');
      }
      geometry.clear();
      for (const candidate of areas.values()) candidate.animator.cancel(true);
      geometry.refreshAtActivation(allTargets());
      const directionItems: ItemGeometry[] = [];
      if (area.options.direction === 'auto') {
        for (const [index, element] of elements.entries()) {
          const rect = rectFor(element);
          if (isRendered(rect)) directionItems.push({ id: ids[index]!, rect });
          if (directionItems.length === 2) break;
        }
      }
      const sourceDirection = resolveDirection(area.options.direction, directionItems);
      const sourceRect = rectFor(sourceElement);
      const gridOffset = {
        x: sourceRect.left + sourceRect.width / 2 - activeSession.origin.clientX,
        y: sourceRect.top + sourceRect.height / 2 - activeSession.origin.clientY,
      };
      const feedbackMode = transferMode === 'copy' ? 'copy' : 'move';
      const feedback = createFeedback(
        sourceElement,
        platform,
        area.options.placeholder,
        feedbackMode,
        {
          overlay: area.options.dragOverlay,
          context: {
            itemId,
            itemIds: selectedIds,
            source: context.source,
            mode: feedbackMode,
            destination: context.destination,
            rejection: null,
          },
        },
      );
      if (feedbackMode === 'move') {
        feedback.place(parent, sourceElement);
      }
      active = {
        gridOffset,
        sourceDirection,
        areaSnapshots,
        sourceArea: area,
        sourceElement,
        sourceElements,
        itemId,
        itemIds: selectedIds,
        sourceIndex,
        context,
        feedback,
        lastRejection: null,
        rejectionTarget: null,
        swapTarget: null,
        overArea: area,
        transferMode,
      };
      area.element.setAttribute('data-comins-sortable-over', '');
      session.activate(activeSession);
      dragClick = 'held';
      dragPointerId = activeSession.pointerId;
      if (otherPointerId === dragPointerId) otherPointerId = null;
      observeScroll();
      const activating = active;
      try {
        feedback.render();
        if (active !== activating) return false;
        feedback.runCallback(() => options.onDragStart?.(context));
        if (active !== activating) return false;
      } catch (error) {
        afterSensor(() => finish('error', undefined, error));
        return false;
      }
      return true;
    } catch (error) {
      if (session.state.status === 'pending') {
        session.abandon();
        afterSensor(() => report(error));
        return false;
      }
      throw error;
    }
  };

  const startAttempt = (area: ScopeArea, event: PointerEvent): void => {
    if (destroyed || session.state.status !== 'idle'
      || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    const target = asElement(event.target);
    if (target === null) {
      return;
    }
    const sourceElement = directItems(area).find((item) => (
      item === target || item.contains(target)
    )) ?? null;
    if (sourceElement === null) {
      if (area.options.multiDrag) clearSelections();
      return;
    }
    if (!allowsPointerTarget(target, sourceElement, area.options)) return;
    const elements = directItems(area);
    const sourceIndex = elements.indexOf(sourceElement);
    if (sourceIndex === -1) {
      return;
    }
    let itemId: SortableId;
    try {
      itemId = area.options.getItemId(sourceElement);
    } catch (error) {
      report(error);
      return;
    }
    if (itemId === undefined || itemId === null) {
      report(new SortableError('MISSING_ITEM_ID'));
      return;
    }
    if (area.options.multiDrag) {
      updateSelection(area, sourceElement, event);
    }
    const origin: PointerSnapshot = pointerSnapshot(event, event.clientX, event.clientY);
    const pending: PendingSession = {
      pointerId: event.pointerId,
      pointerType: origin.type,
      itemId,
      source: { areaId: area.options.areaId, index: sourceIndex },
      origin,
    };
    session.pending(pending);

    let afterSensorCallback: (() => void) | null = null;
    let sensor!: PointerSensor;
    sensor = createPointerSensor({
      activationDistance: area.options.activationDistance,
      platform: sensorPlatform,
      handle: area.options.handle,
      ignore: area.options.ignore,
      onActivate: (pointer) => activate(
        area,
        sourceElement as Element,
        pointer,
        (callback) => {
          afterSensorCallback = callback;
        },
      ),
      onMove: (pointer, releasing) => move(pointer, !releasing),
      onCancel: (reason) => finish(reason),
      onRelease: (pointer) => {
        try {
          release(pointer);
        } finally {
          // Measured after the change callbacks, which can take longer than the window.
          if (dragClick !== null) dragClick = platform.window.performance.now();
        }
      },
      onEnd: () => {
        if (attempt?.sensor === sensor) {
          attempt = null;
        }
        // A callback can cancel the drag while the pointer goes up; its click still follows.
        if (dragClick === 'held' && releasedPointerId === dragPointerId) {
          dragClick = platform.window.performance.now();
        }
        releasedPointerId = null;
        if (session.state.status === 'pending') {
          session.abandon();
        }
        const callback = afterSensorCallback;
        afterSensorCallback = null;
        callback?.();
      },
    });
    attempt = { area, sourceElement, sensor };
    if (!sensor.pointerDown(event, sourceElement)) {
      attempt = null;
      session.abandon();
    }
  };

  const registerArea = (
    element: Element,
    areaOptions: SortableAreaOptions,
  ): (() => void) => {
    if (destroyed) {
      throw new SortableError('INVALID_OPTION');
    }
    if (element.ownerDocument !== platform.document) {
      throw new SortableError('INVALID_ELEMENT');
    }
    const normalized = normalizeAreaOptions(areaOptions, defaultGroup);
    validateSelectors(element, normalized);
    const registered = registeredArea(element, normalized);
    const disposeRegistry = registry.register(registered);
    const hadAreaAttribute = element.hasAttribute('data-comins-sortable-area');
    const areaAttribute = element.getAttribute('data-comins-sortable-area');
    element.setAttribute('data-comins-sortable-area', normalized.areaId);
    const area: ScopeArea = {
      element,
      itemBoundary: null,
      options: normalized,
      rawOptions: areaOptions,
      registered,
      disposeRegistry,
      dispose: () => {},
      pointerDown: (() => {}) as EventListener,
      contextMenu: (() => {}) as EventListener,
      press: forgetDragClick as EventListener,
      pressEnd: releaseHeldDragClick as EventListener,
      keyPress: forgetDragClickOnKey as EventListener,
      click: suppressDragClick as EventListener,
      hadAreaAttribute,
      areaAttribute,
      animator: createLayoutAnimator(
        element,
        normalized.item,
        normalized.animation,
        platform.window,
      ),
      disposed: false,
    };
    directItems(area);
    area.pointerDown = ((event: PointerEvent) => startAttempt(area, event)) as EventListener;
    area.contextMenu = ((event: MouseEvent) => {
      if (!area.options.multiDrag || area.options.disabled || !event.ctrlKey) return;
      const target = asElement(event.target);
      if (target === null) return;
      // Child areas own their input; explicit handles still take precedence over ignore.
      let current: Element | null = target;
      while (current !== null && current !== area.element) {
        if (registry.getByElement(current) !== undefined) return;
        current = current.parentElement;
      }
      const source = directItems(area).find((item) => item === target || item.contains(target));
      if (source !== undefined && allowsPointerTarget(target, source, area.options)) {
        event.preventDefault();
      }
    }) as EventListener;
    // Capture, so that an item's own handlers neither hide a new press nor see the click first.
    element.addEventListener('pointerdown', area.press, true);
    element.addEventListener('pointerup', area.pressEnd, true);
    element.addEventListener('keydown', area.keyPress, true);
    element.addEventListener('keyup', area.keyPress, true);
    element.addEventListener('click', area.click, true);
    element.addEventListener('pointerdown', area.pointerDown);
    element.addEventListener('contextmenu', area.contextMenu);
    areas.set(normalized.areaId, area);
    if (observingScroll) trackScrollParents(element);

    area.dispose = disposeOnce(() => {
      area.disposed = true;
      runCleanups([
        () => {
          const endsDrag = (
            attempt?.area === area
            || active?.sourceArea === area
            || active?.context.destination?.areaId === normalized.areaId
          );
          if (endsDrag) {
            if (attempt !== null) attempt.sensor.unmount();
            else finish('unmounted');
          }
        },
        () => element.removeEventListener('pointerdown', area.pointerDown),
        () => element.removeEventListener('contextmenu', area.contextMenu),
        () => element.removeEventListener('pointerdown', area.press, true),
        () => element.removeEventListener('pointerup', area.pressEnd, true),
        () => element.removeEventListener('keydown', area.keyPress, true),
        () => element.removeEventListener('keyup', area.keyPress, true),
        () => element.removeEventListener('click', area.click, true),
        () => area.animator.destroy(),
        () => disposeSelection(area),
        () => area.disposeRegistry(),
        () => {
          if (areas.get(normalized.areaId) === area) areas.delete(normalized.areaId);
        },
        () => {
          if (hadAreaAttribute) {
            element.setAttribute('data-comins-sortable-area', areaAttribute ?? '');
          } else {
            element.removeAttribute('data-comins-sortable-area');
          }
        },
      ]);
    });
    return area.dispose;
  };

  return {
    registerArea,
    updateArea(areaId, patch) {
      const area = areas.get(areaId);
      if (area === undefined || area.disposed) {
        throw new SortableError('INVALID_ELEMENT');
      }
      const nextRaw: SortableAreaOptions = {
        ...area.rawOptions,
        ...patch,
        areaId,
      };
      const next = normalizeAreaOptions(nextRaw, defaultGroup);
      validateSelectors(area.element, next);
      const nextRegistered = registeredArea(area.element, next);
      const validation = area.options.group !== next.group || area.options.getItemId !== next.getItemId
        ? 'all'
        // Frameworks update areas one after another, so a sibling can still hold a moved item.
        : area.options.item === next.item ? 'none' : isBatchedItemIdReader(next.getItemId) ? 'area' : 'all';
      if (validation === 'none') {
        // The selection is synced below. Fail before any option is applied if it cannot be read.
        const readItemId = itemIdReaderForPass(next);
        for (const element of directItems(area)) {
          if ((readItemId(element) ?? null) === null) throw new SortableError('MISSING_ITEM_ID');
        }
      }
      area.disposeRegistry();
      try {
        area.disposeRegistry = registry.register(nextRegistered, validation);
      } catch (error) {
        area.disposeRegistry = registry.register(area.registered, 'none');
        throw error;
      }
      if (area.options.selectedClass !== next.selectedClass || area.options.item !== next.item) {
        clearSelectionMarkers(area);
      }
      area.options = next;
      area.rawOptions = nextRaw;
      area.registered = nextRegistered;
      area.animator.update(next.item, next.animation);
      invalidateTargets(areaTargets(area), 'framework');
      syncSelection(area);
      const disablesDrag = (
        next.disabled
        && (
          active?.sourceArea === area
          || active?.context.destination?.areaId === areaId
        )
      );
      if (disablesDrag) {
        if (attempt !== null) {
          attempt.sensor.cancel('disabled');
        } else {
          finish('disabled');
        }
      }
    },
    refreshArea(areaId) {
      const area = areas.get(areaId);
      if (area === undefined || area.disposed) {
        throw new SortableError('INVALID_ELEMENT');
      }
      directItems(area);
      area.animator.play();
      invalidateTargets(areaTargets(area), 'framework');
    },
    cancel() {
      if (attempt !== null) {
        attempt.sensor.cancel('escape');
      } else if (active !== null) {
        finish('escape');
      }
    },
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      runCleanups([
        () => {
          if (attempt !== null) attempt.sensor.destroy();
          else if (active !== null) finish('destroyed');
        },
        () => runCleanups([...areas.values()].map((area) => area.dispose)),
        () => areas.clear(),
      ]);
    },
  };

  function clearSelectionMarkers(area: ScopeArea): void {
    for (const element of directItems(area)) {
      element.classList.remove(area.options.selectedClass);
      element.removeAttribute('data-comins-sortable-selected');
    }
  }

  function areaUnchanged(dragging: ActiveDrag, area: ScopeArea): boolean {
    const snapshot = dragging.areaSnapshots.get(area);
    if (snapshot === undefined || area.disposed) return false;
    try {
      const elements = directItems(area);
      const readItemId = itemIdReaderForPass(area.options);
      return elements.length === snapshot.elements.length && elements.every((element, index) => (
        element === snapshot.elements[index] && readItemId(element) === snapshot.ids[index]
      ));
    } catch {
      return false;
    }
  }

  function disposeSelection(area: ScopeArea): void {
    runCleanups([
      () => clearSelectionMarkers(area),
      () => { selections.delete(area.options.areaId); },
      () => { selectionAnchors.delete(area.options.areaId); },
    ]);
  }

  function clearSelections(exceptAreaId?: string): void {
    for (const [areaId, selected] of selections) {
      if (areaId === exceptAreaId) continue;
      selected.clear();
      selectionAnchors.delete(areaId);
      const area = areas.get(areaId);
      if (area !== undefined) syncSelection(area);
    }
  }

  function updateSelection(area: ScopeArea, element: Element, event: PointerEvent): void {
    const readItemId = itemIdReaderForPass(area.options);
    const itemId = readItemId(element);
    const ids = directItems(area).map(readItemId);
    let selected = selections.get(area.options.areaId);
    if (selected === undefined) {
      selected = new Set();
      selections.set(area.options.areaId, selected);
    }
    const additive = event.ctrlKey || event.metaKey;
    if (event.shiftKey) {
      clearSelections(area.options.areaId);
      // The anchor item can leave the list through a transfer or an owner update.
      const previousAnchor = selectionAnchors.get(area.options.areaId);
      const anchorId = previousAnchor !== undefined && ids.includes(previousAnchor)
        ? previousAnchor
        : itemId;
      selectionAnchors.set(area.options.areaId, anchorId);
      const anchorIndex = ids.indexOf(anchorId);
      const itemIndex = ids.indexOf(itemId);
      selected.clear();
      for (const id of ids.slice(
        Math.min(anchorIndex, itemIndex),
        Math.max(anchorIndex, itemIndex) + 1,
      )) selected.add(id);
    } else if (additive) {
      clearSelections(area.options.areaId);
      if (selected.has(itemId)) selected.delete(itemId);
      else selected.add(itemId);
      selectionAnchors.set(area.options.areaId, itemId);
    } else if (!selected.has(itemId)) {
      clearSelections(area.options.areaId);
      selected.clear();
      selected.add(itemId);
      selectionAnchors.set(area.options.areaId, itemId);
    }
    syncSelection(area);
  }

  function orderedSelectedIds(area: ScopeArea, ids: readonly SortableId[], itemId: SortableId): SortableId[] {
    const selected = selections.get(area.options.areaId);
    if (selected === undefined || !selected.has(itemId)) return [itemId];
    return ids.filter((id) => selected.has(id));
  }

  function updateSelectionAfterChange(change: SortableChange): void {
    const moved = change.itemIds ?? [change.itemId];
    const sourceSelection = selections.get(change.source.areaId);
    if (sourceSelection === undefined) return;
    for (const itemId of moved) sourceSelection.delete(itemId);
    // Only a multi-drag area can show and later clear a selection.
    if (change.operation !== 'swap' && areas.get(change.destination.areaId)?.options.multiDrag === true) {
      let destinationSelection = selections.get(change.destination.areaId);
      if (destinationSelection === undefined) {
        destinationSelection = new Set();
        selections.set(change.destination.areaId, destinationSelection);
      }
      for (const itemId of moved) destinationSelection.add(itemId);
    }
  }

  function syncSelection(area: ScopeArea): void {
    const selected = selections.get(area.options.areaId) ?? new Set<SortableId>();
    const readItemId = itemIdReaderForPass(area.options);
    for (const element of directItems(area)) {
      const isSelected = selected.has(readItemId(element));
      if (isSelected) {
        element.classList.add(area.options.selectedClass);
        element.setAttribute('data-comins-sortable-selected', '');
      } else {
        element.classList.remove(area.options.selectedClass);
        element.removeAttribute('data-comins-sortable-selected');
      }
    }
  }

  function syncAllSelections(): void {
    for (const area of areas.values()) syncSelection(area);
  }
}

function normalizeAreaOptions(
  options: SortableAreaOptions,
  defaultGroup: string,
): NormalizedAreaOptions {
  if (typeof options.areaId !== 'string' || options.areaId.length === 0) {
    throw new SortableError('INVALID_OPTION');
  }
  if (typeof options.item !== 'string' || options.item.length === 0) {
    throw new SortableError('INVALID_OPTION');
  }
  const direction = options.direction ?? 'auto';
  if (direction !== 'vertical' && direction !== 'horizontal' && direction !== 'grid' && direction !== 'auto') {
    throw new SortableError('INVALID_OPTION');
  }
  const activationDistance = finiteNonNegative(options.activationDistance ?? 4);
  const emptyInsertThreshold = finiteNonNegative(options.emptyInsertThreshold ?? 8);
  const swapThreshold = options.swapThreshold === undefined
    ? undefined
    : finiteUnitInterval(options.swapThreshold);
  const animation = normalizeAnimation(options.animation) ?? false;
  const placeholder = normalizePlaceholder(options.placeholder);
  const getItemId = options.getItemId ?? ((element: Element) => (
    element.getAttribute('data-sortable-id') as SortableId
  ));
  const group = normalizeGroup(options.group, defaultGroup);

  return {
    areaId: options.areaId,
    group: group.name,
    item: options.item,
    getItemId,
    direction,
    disabled: options.disabled ?? false,
    ...(options.handle === undefined ? {} : { handle: options.handle }),
    ignore: options.ignore,
    activationDistance,
    emptyInsertThreshold,
    ...(swapThreshold === undefined ? {} : { swapThreshold }),
    invertSwap: options.invertSwap ?? false,
    swap: options.swap ?? false,
    multiDrag: options.multiDrag ?? false,
    selectedClass: normalizeClassName(options.selectedClass ?? 'comins-sortable__selected'),
    autoScroll: options.autoScroll ?? true,
    animation,
    placeholder,
    dragOverlay: normalizeDragOverlay(options.dragOverlay),
    ...(options.parent === undefined ? {} : { parent: normalizeParent(options.parent) }),
    accept: options.accept ?? (() => true),
    pull: group.pull,
    put: group.put,
    ...(options.prepareCopy === undefined ? {} : { prepareCopy: options.prepareCopy }),
  };
}

function normalizePlaceholder(
  placeholder: SortableAreaOptions['placeholder'],
): SortablePlaceholderOptions {
  if (placeholder === undefined) {
    return { preset: 'default' };
  }
  if (typeof placeholder !== 'object' || placeholder === null) {
    throw new SortableError('INVALID_OPTION');
  }
  const preset = placeholder.preset ?? 'default';
  if (preset !== 'default' && preset !== 'skeleton') {
    throw new SortableError('INVALID_OPTION');
  }
  if (
    placeholder.className !== undefined
    && (typeof placeholder.className !== 'string' || placeholder.className.trim().length === 0)
  ) {
    throw new SortableError('INVALID_OPTION');
  }
  if (placeholder.render !== undefined && typeof placeholder.render !== 'function') {
    throw new SortableError('INVALID_OPTION');
  }
  return {
    preset,
    ...(placeholder.render === undefined ? {} : { render: placeholder.render }),
    ...(placeholder.className === undefined
      ? {}
      : { className: placeholder.className.trim().replace(/\s+/g, ' ') }),
  };
}

function normalizeDragOverlay(overlay: SortableAreaOptions['dragOverlay']): SortableDragOverlayOptions | undefined {
  if (overlay === undefined) return undefined;
  if (typeof overlay !== 'object' || overlay === null || typeof overlay.render !== 'function') {
    throw new SortableError('INVALID_OPTION');
  }
  return { render: overlay.render };
}

function normalizeParent(parent: SortableParentLocation): SortableParentLocation {
  if (
    typeof parent !== 'object'
    || parent === null
    || typeof parent.areaId !== 'string'
    || parent.areaId.length === 0
    || (typeof parent.itemId !== 'string' && typeof parent.itemId !== 'number')
  ) {
    throw new SortableError('INVALID_OPTION');
  }
  return { areaId: parent.areaId, itemId: parent.itemId };
}

function normalizeGroup(
  group: SortableAreaOptions['group'],
  defaultGroup: string,
): Pick<NormalizedAreaOptions, 'pull' | 'put'> & { name: string } {
  if (group === undefined || typeof group === 'string') {
    const name = group ?? defaultGroup;
    if (name.length === 0) {
      throw new SortableError('INVALID_OPTION');
    }
    return {
      name,
      pull: () => 'move',
      put: (_context, sourceGroup) => sourceGroup === name,
    };
  }
  if (
    typeof group !== 'object'
    || group === null
    || typeof group.name !== 'string'
    || group.name.length === 0
  ) {
    throw new SortableError('INVALID_OPTION');
  }

  const pull = group.pull ?? 'move';
  if (
    pull !== false
    && pull !== 'move'
    && pull !== 'copy'
    && typeof pull !== 'function'
  ) {
    throw new SortableError('INVALID_OPTION');
  }
  const put = group.put ?? [group.name];
  if (
    typeof put !== 'boolean'
    && typeof put !== 'function'
    && !(
      Array.isArray(put)
      && put.every((name) => typeof name === 'string' && name.length > 0)
    )
  ) {
    throw new SortableError('INVALID_OPTION');
  }

  return {
    name: group.name,
    pull: typeof pull === 'function' ? pull : () => pull,
    put: typeof put === 'function'
      ? (context) => put(context)
      : typeof put === 'boolean'
        ? () => put
        : (_context, sourceGroup) => put.includes(sourceGroup),
  };
}

function finiteNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new SortableError('INVALID_OPTION');
  }
  return value;
}

function finiteUnitInterval(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new SortableError('INVALID_OPTION');
  }
  return value;
}

function normalizeClassName(value: string): string {
  const normalized = value.trim();
  if (normalized.length === 0 || /\s/.test(normalized)) {
    throw new SortableError('INVALID_OPTION');
  }
  return normalized;
}

function validateSelectors(
  element: Element,
  options: NormalizedAreaOptions,
): void {
  for (const selector of [options.item, options.handle, options.ignore]) {
    if (selector === undefined) {
      continue;
    }
    try {
      element.matches(selector);
    } catch {
      throw new SortableError('INVALID_OPTION');
    }
  }
}

function registeredArea(
  element: Element,
  options: NormalizedAreaOptions,
): RegisteredArea {
  return {
    element,
    areaId: options.areaId,
    group: options.group,
    direction: options.direction,
    disabled: options.disabled,
    itemSelector: options.item,
    getItemId: options.getItemId,
    accept: options.accept,
  };
}

function directItems(area: ScopeArea): Element[] {
  const items = Array.from(area.element.querySelectorAll(area.options.item)).filter(
    (element) => (
      element.parentElement === area.element
      && !element.hasAttribute('data-comins-sortable-placeholder')
    ),
  );
  area.itemBoundary = itemBoundary(area.element, items, area.itemBoundary);
  return items;
}

function locateDestination(
  dragging: ActiveDrag,
  pointer: PointerSnapshot,
  hits: readonly Element[],
  areas: ReadonlyMap<string, ScopeArea>,
  registry: AreaRegistry,
  rectFor: (element: Element) => RectSnapshot,
  window: Window,
): {
  destination?: LocatedDestination;
  rejection: RejectionReason | null;
  rejectionTarget?: Element;
} {
  const context = { ...dragging.context, pointer };
  const directAreas = uniqueAreasFromHits(hits, registry, areas);
  const acceptance = new Map<ScopeArea, boolean>();
  const groupAcceptance = new Map<ScopeArea, boolean>();
  const destinations = new Map<ScopeArea, LocatedDestination>();
  const itemsByArea = new Map<ScopeArea, Element[]>();
  const itemsFor = (area: ScopeArea): Element[] => {
    let items = itemsByArea.get(area);
    if (items === undefined) {
      items = directItems(area);
      itemsByArea.set(area, items);
    }
    return items;
  };
  const directionFor = (area: ScopeArea, geometries: readonly ItemGeometry[]) => (
    area === dragging.sourceArea && geometries.length < 2
      ? resolveDirection(area.options.direction === 'auto' ? dragging.sourceDirection : area.options.direction, geometries)
      : resolveDirection(area.options.direction, geometries)
  );
  const destinationFor = (area: ScopeArea): LocatedDestination => {
    const cached = destinations.get(area);
    if (cached !== undefined) {
      return cached;
    }
    const allElements = itemsFor(area);
    if (dragging.sourceArea.options.swap && area === dragging.sourceArea) {
      const target = directItemFromHits(area, hits, dragging.sourceElement, allElements);
      if (target !== null) {
        const targetIndex = allElements.indexOf(target);
        const destination: LocatedDestination = {
          area,
          location: { areaId: area.options.areaId, index: targetIndex },
          before: target,
        };
        destinations.set(area, destination);
        return destination;
      }
    }
    const excluded = area === dragging.sourceArea
      ? new Set(dragging.sourceElements)
      : new Set<Element>();
    const elements = allElements.filter((element) => !excluded.has(element));
    const readItemId = itemIdReaderForPass(area.options);
    const itemGeometry = elements.map((element) => ({
      element,
      geometry: {
        id: readItemId(element),
        rect: rectFor(element),
      } satisfies ItemGeometry,
    }));
    // Unrendered items (display: none) have an empty rect at the origin, which breaks
    // the ordered geometry. Measure rendered items, then map back to the full list.
    const renderedIndexes: number[] = [];
    const geometries: ItemGeometry[] = [];
    for (const [itemIndex, { geometry }] of itemGeometry.entries()) {
      if (!isRendered(geometry.rect)) continue;
      renderedIndexes.push(itemIndex);
      geometries.push(geometry);
    }
    const toRenderedIndex = (itemIndex: number): number => {
      if (renderedIndexes.length === itemGeometry.length) return itemIndex;
      const found = renderedIndexes.findIndex((candidate) => candidate >= itemIndex);
      return found === -1 ? renderedIndexes.length : found;
    };
    const direction = directionFor(area, geometries);
    // Grid feedback follows the grabbed card's center, independently of where
    // its handle was pressed. Area hits and swap targets still use the pointer.
    const point = direction === 'grid'
      ? { x: pointer.clientX + dragging.gridOffset.x, y: pointer.clientY + dragging.gridOffset.y }
      : { x: pointer.clientX, y: pointer.clientY };
    const previous = dragging.context.destination;
    const currentPlaceholder = dragging.feedback?.placeholder;
    const placeholderRect = currentPlaceholder?.getBoundingClientRect();
    const overCurrentPlaceholder = (
      currentPlaceholder?.parentElement === area.element
      && placeholderRect !== undefined
      && point.x >= placeholderRect.left
      && point.x <= placeholderRect.right
      && point.y >= placeholderRect.top
      && point.y <= placeholderRect.bottom
    );
    if (
      overCurrentPlaceholder
      && previous?.areaId === area.options.areaId
      && previous.index >= 0
      && previous.index <= itemGeometry.length
    ) {
      const destination: LocatedDestination = {
        area,
        location: previous,
        before: itemGeometry[previous.index]?.element
          ?? trailingNonSortableSibling(area, allElements),
      };
      destinations.set(area, destination);
      return destination;
    }
    const movement = direction === 'vertical' ? pointer.deltaY : pointer.deltaX;
    const previousIndex = previous?.areaId === area.options.areaId
      ? toRenderedIndex(previous.index)
      : undefined;
    const pointerIndex = (axis: 'vertical' | 'horizontal'): number => insertionIndex({
      pointer: point,
      direction: axis,
      items: geometries,
      midpointTie: area === dragging.sourceArea && movement < 0 ? 'before' : 'after',
    });
    const renderedIndex = direction === 'grid'
      ? gridInsertionIndex({
          pointer: point,
          items: geometries,
          previousIndex: previousIndex ?? 0,
        })
      : area.options.swapThreshold !== undefined
        ? thresholdInsertionIndex({
            pointer: point,
            direction,
            items: geometries,
            movement,
            swapThreshold: area.options.swapThreshold,
            invertSwap: area.options.invertSwap,
            // Below the threshold the position stays; on entry there is none to keep yet.
            previousIndex: previousIndex ?? pointerIndex(direction),
          })
        : pointerIndex(direction);
    const lastRenderedIndex = renderedIndexes[renderedIndexes.length - 1];
    const index = previous !== null && renderedIndex === previousIndex
      ? previous.index
      : renderedIndexes[renderedIndex]
        ?? (lastRenderedIndex === undefined ? itemGeometry.length : lastRenderedIndex + 1);
    const destination: LocatedDestination = {
      area,
      location: { areaId: area.options.areaId, index },
      before: itemGeometry[index]?.element ?? trailingNonSortableSibling(area, allElements),
    };
    destinations.set(area, destination);
    return destination;
  };
  /** Whether the area's group takes the item. The area's own accept can still refuse it. */
  const groupTakes = (area: ScopeArea): boolean => {
    const cached = groupAcceptance.get(area);
    if (cached !== undefined) return cached;
    const taken = area === dragging.sourceArea || (
      dragging.transferMode !== false
      && area.options.put(
        { ...context, destination: destinationFor(area).location },
        dragging.sourceArea.options.group,
      )
    );
    groupAcceptance.set(area, taken);
    return taken;
  };
  const acceptsArea = (area: ScopeArea): boolean => {
    const cached = acceptance.get(area);
    if (cached !== undefined || acceptance.has(area)) {
      return cached as boolean;
    }
    const candidate = destinationFor(area);
    const candidateContext: DragContext = {
      ...context,
      destination: candidate.location,
    };
    const accepted = groupTakes(area) && area.options.accept(candidateContext);
    acceptance.set(area, accepted);
    return accepted;
  };
  const sourceGroup = dragging.sourceArea.options.group;
  const acceptedAreas: ScopeArea[] = [];
  for (const area of directAreas) {
    const nestedCycle = createsNestedCycle(dragging, area, areas);
    // Hits run from the innermost area outward. Once a nested area accepts the item,
    // an area around it whose group does not take the item is not a destination. One whose
    // group takes it can still refuse the drop, as can a disabled one.
    const enclosesAccepted = acceptedAreas.some((inner) => area.element.contains(inner.element));
    // While a column moves over another column's cards, the card list is content of
    // that column rather than a competing destination. A list whose group takes the
    // column is a destination, and its accept can refuse the drop.
    const isForeignContent = !enclosesAccepted
      && !nestedCycle
      && area.options.group !== sourceGroup
      && directAreas.some((outer) => (
        outer !== area
        && outer.options.group === sourceGroup
        && outer.element.contains(area.element)
      ))
      && !groupTakes(area);
    if (isForeignContent) continue;
    if (!enclosesAccepted) {
      const nonItem = directNonItemHit(area, hits, itemsFor(area));
      if (nonItem !== null) {
        return { rejection: 'not-accepted', rejectionTarget: nonItem };
      }
    }
    if (nestedCycle) {
      return { rejection: 'nested-cycle', rejectionTarget: area.element };
    }
    if (area.options.disabled) {
      return { rejection: 'disabled', rejectionTarget: area.element };
    }
    if (enclosesAccepted && !groupTakes(area)) continue;
    if (!acceptsArea(area)) {
      return { rejection: 'not-accepted', rejectionTarget: area.element };
    }
    acceptedAreas.push(area);
  }

  /**
   * The direction in which the area's items form a single line in document order, or null.
   * Only such a line has its first and last item at the ends of the area.
   */
  const endsDirection = (area: ScopeArea, elements: readonly Element[]): 'vertical' | 'horizontal' | null => {
    const placeholder = dragging.feedback?.placeholder;
    if (placeholder == null || !area.element.contains(placeholder)) return null;
    // The placeholder takes the place of the dragged element. Other selected items keep theirs.
    const line = elements.filter((element) => element !== dragging.sourceElement);
    let next = placeholder.nextSibling;
    while (next !== null && !line.some((element) => element === next)) next = next.nextSibling;
    const place = line.findIndex((element) => element === next);
    line.splice(place < 0 ? line.length : place, 0, placeholder);
    // SVG elements have no offsets, and a placeholder does not take the place of an inline item.
    if (line.some((element) => (
      !('offsetTop' in element) || window.getComputedStyle(element).display === 'inline'
    ))) return null;
    // Unlike client rectangles, offsets leave out the transforms of a running animation.
    const boxes = (line as HTMLElement[])
      .map(({ offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height }) => (
        { left, top, right: left + width, bottom: top + height }
      ))
      .filter((box) => box.right > box.left || box.bottom > box.top);
    // One item alone does not show in which direction the list runs.
    if (boxes.length < 2) return null;
    const { direction } = area.options;
    const runs = (follows: (box: typeof boxes[number], before: typeof boxes[number]) => boolean) => (
      boxes.every((box, at) => at === 0 || follows(box, boxes[at - 1]!))
    );
    if ((direction === 'auto' || direction === 'vertical') && runs((box, before) => (
      box.top > before.top && box.left < before.right && before.left < box.right
    ))) return 'vertical';
    if ((direction === 'auto' || direction === 'horizontal') && runs((box, before) => (
      box.left > before.left && box.top < before.bottom && before.top < box.bottom
    ))) return 'horizontal';
    return null;
  };

  /**
   * Moving an item to an end of a list easily carries the pointer a little past that end,
   * so the list that was the destination until then keeps the item there.
   */
  const passedListEnd = (): LocatedDestination | null => {
    const previous = dragging.context.destination;
    const area = previous === null ? undefined : areas.get(previous.areaId);
    if (area === undefined || area.disposed || area.options.disabled) return null;
    // Within the source area a swap needs a target, and a copy shows no placeholder.
    if (area === dragging.sourceArea && (area.options.swap || dragging.transferMode === 'copy')) return null;
    const { clientX: x, clientY: y } = pointer;
    const { left, right, top, bottom } = rectFor(area.element);
    // Leave before looking at every item when no end can be near.
    if (Math.max(left - x, x - right, top - y, y - bottom) > LIST_END_DISTANCE) return null;
    const allElements = itemsFor(area);
    const elements = allElements.filter((element) => (
      area !== dragging.sourceArea || !dragging.sourceElements.includes(element)
    ));
    const rendered = elements
      .map((element, index) => ({ index, geometry: { id: '', rect: rectFor(element) } }))
      .filter(({ geometry }) => isRendered(geometry.rect));
    // Without another visible item nothing would be passed.
    if (rendered.length === 0) return null;
    const direction = endsDirection(area, allElements);
    if (direction === null) return null;
    const [position, start, end, isBeside] = direction === 'vertical'
      ? [y, top, bottom, x < left || x > right] as const
      : [x, left, right, y < top || y > bottom] as const;
    // Hit tests leave out the end edge itself, so a pointer exactly on it is past the end.
    const isPastStart = position < start;
    if (isBeside || (!isPastStart && position < end)) return null;
    const { display, flexWrap } = window.getComputedStyle(area.element);
    if (display.includes('flex') && flexWrap !== 'nowrap') return null;
    if (isScrolledContent(area.element, window) || createsNestedCycle(dragging, area, areas)) return null;
    // Without a visible item in between, hidden items do not change their order either.
    const isAlreadyThere = !rendered.some((item) => (
      isPastStart ? item.index < previous!.index : item.index >= previous!.index
    ));
    const index = isAlreadyThere ? previous!.index
      : isPastStart ? rendered[0]!.index : rendered[rendered.length - 1]!.index + 1;
    const destination: LocatedDestination = {
      area,
      location: { areaId: area.options.areaId, index },
      before: elements[index] ?? trailingNonSortableSibling(area, allElements),
    };
    destinations.set(area, destination);
    return acceptsArea(area) ? destination : null;
  };

  const directGeometries = acceptedAreas.map((area) => areaGeometry(
    area,
    rectFor,
    () => acceptsArea(area),
  ));
  const groupAreas = [...areas.values()].filter((area) => !area.disposed);
  const emptyGeometries = groupAreas
    .filter((area) => (
      itemsFor(area).filter((element) => (
        area !== dragging.sourceArea || !dragging.sourceElements.includes(element)
      )).length === 0
    ))
    .map((area) => areaGeometry(area, rectFor, () => acceptsArea(area)));
  const area = findAreaAtPoint({
    point: { x: pointer.clientX, y: pointer.clientY },
    directHits: directGeometries,
    emptyAreas: emptyGeometries,
    emptyInsertThreshold: 0,
    sourceGroup: dragging.sourceArea.options.group,
    context,
    acceptsGroup: () => true,
  });
  if (area === undefined) {
    const passed = directAreas.length === 0 ? passedListEnd() : null;
    return passed === null ? { rejection: null } : { rejection: null, destination: passed };
  }
  const scopeArea = areas.get(area.areaId);
  if (scopeArea === undefined) {
    return { rejection: null };
  }
  // Direct hits were checked before drop-policy callbacks. A destination found
  // through the empty-area threshold can be absent from the hit chain.
  if (!directAreas.includes(scopeArea) && createsNestedCycle(dragging, scopeArea, areas)) {
    return { rejection: 'nested-cycle', rejectionTarget: scopeArea.element };
  }
  return {
    rejection: null,
    destination: destinationFor(scopeArea),
  };
}

/** Whether the area or a box around it, except the page, scrolls or clips, so an end can be hidden. */
function isScrolledContent(element: Element, window: Window): boolean {
  const { body, documentElement } = element.ownerDocument;
  for (
    let ancestor: Element | null = element;
    ancestor !== null && ancestor !== body && ancestor !== documentElement;
    ancestor = ancestor.parentElement
  ) {
    const overflows = ancestor.scrollHeight > ancestor.clientHeight || ancestor.scrollWidth > ancestor.clientWidth;
    if (!overflows) continue;
    const { overflowX, overflowY } = window.getComputedStyle(ancestor);
    if (overflowX !== 'visible' || overflowY !== 'visible') return true;
  }
  return false;
}

function isRendered(rect: RectSnapshot): boolean {
  return rect.width > 0 || rect.height > 0;
}

function directNonItemHit(
  area: ScopeArea,
  hits: readonly Element[],
  items: readonly Element[],
): Element | null {
  for (const hit of hits) {
    if (hit === area.element) {
      continue;
    }
    if (!area.element.contains(hit)) {
      continue;
    }
    let directChild = hit;
    while (
      directChild.parentElement !== null
      && directChild.parentElement !== area.element
    ) {
      directChild = directChild.parentElement;
    }
    if (directChild.parentElement !== area.element) {
      continue;
    }
    if (
      items.includes(directChild)
      || directChild.hasAttribute('data-comins-sortable-placeholder')
    ) {
      return null;
    }
    return directChild;
  }
  return null;
}

function directItemFromHits(
  area: ScopeArea,
  hits: readonly Element[],
  source: Element,
  items: readonly Element[],
): Element | null {
  for (const hit of hits) {
    let current: Element | null = hit;
    while (current !== null && current.parentElement !== area.element) {
      current = current.parentElement;
    }
    if (
      current !== null
      && current !== source
      && current.parentElement === area.element
      && items.includes(current)
    ) return current;
  }
  return null;
}

function createsNestedCycle(
  dragging: ActiveDrag,
  destination: ScopeArea,
  areas: ReadonlyMap<string, ScopeArea>,
): boolean {
  let parent = destination.options.parent;
  const visited = new Set<string>();
  while (parent !== undefined) {
    if (
      parent.areaId === dragging.sourceArea.options.areaId
      && dragging.itemIds.includes(parent.itemId)
    ) {
      return true;
    }
    if (visited.has(parent.areaId)) return true;
    visited.add(parent.areaId);
    parent = areas.get(parent.areaId)?.options.parent;
  }
  return false;
}

function uniqueAreasFromHits(
  hits: readonly Element[],
  registry: AreaRegistry,
  areas: ReadonlyMap<string, ScopeArea>,
): ScopeArea[] {
  const result: ScopeArea[] = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    let current: Element | null = hit;
    while (current !== null) {
      const registered = registry.getByElement(current);
      if (registered !== undefined && !seen.has(registered.areaId)) {
        seen.add(registered.areaId);
        const area = areas.get(registered.areaId);
        if (area !== undefined) {
          result.push(area);
        }
        break;
      }
      current = current.parentElement;
    }
  }
  return result;
}

function areaGeometry(
  area: ScopeArea,
  rectFor: (element: Element) => RectSnapshot,
  accept: (context: DragContext) => boolean = area.options.accept,
): AreaGeometry {
  return {
    areaId: area.options.areaId,
    group: area.options.group,
    direction: resolveDirection(area.options.direction, []),
    disabled: area.options.disabled,
    accept,
    depth: elementDepth(area.element),
    rect: rectFor(area.element),
    emptyInsertThreshold: area.options.emptyInsertThreshold,
  };
}

function elementDepth(element: Element): number {
  let depth = 0;
  let current = element.parentElement;
  while (current !== null) {
    depth += 1;
    current = current.parentElement;
  }
  return depth;
}

function trailingNonSortableSibling(
  area: ScopeArea,
  items: readonly Element[],
): Element | null {
  area.itemBoundary = itemBoundary(area.element, items, area.itemBoundary);
  return area.itemBoundary;
}

function pointerSnapshot(
  input: PointerInput,
  originX: number,
  originY: number,
): PointerSnapshot {
  const type = input.pointerType === 'touch' || input.pointerType === 'pen'
    ? input.pointerType
    : 'mouse';
  return {
    type,
    clientX: input.clientX,
    clientY: input.clientY,
    deltaX: input.clientX - originX,
    deltaY: input.clientY - originY,
    altKey: input.altKey === true,
    ctrlKey: input.ctrlKey === true,
    metaKey: input.metaKey === true,
    shiftKey: input.shiftKey === true,
  };
}

function asElement(value: EventTarget | null): Element | null {
  return typeof value === 'object'
    && value !== null
    && 'closest' in value
    && typeof value.closest === 'function'
    ? value as Element
    : null;
}

function locationsEqual(
  left: SortableLocation | null,
  right: SortableLocation | null,
): boolean {
  return left?.areaId === right?.areaId && left?.index === right?.index;
}

function arraysEqual(
  left: readonly SortableId[],
  right: readonly SortableId[],
): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function resultStatus(reason: AfterDragReason): AfterDragResult['status'] {
  if (reason === 'drop') {
    return 'dropped';
  }
  return reason === 'disabled'
    || reason === 'not-accepted'
    || reason === 'nested-cycle'
    || reason === 'state-not-committed'
    ? 'rejected'
    : 'cancelled';
}
