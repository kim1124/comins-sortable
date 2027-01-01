import { SortableError } from '../core/errors.js';
import type {
  CopyItemContext,
  FrameworkSortableChange,
  SortableAreaUpdate,
  SortableChange,
  SortableId,
} from '../core/model.js';
import type { BindingSnapshot, FrameworkAreaBinding, RegistrationWatch } from './bindings.js';
import { BindingRegistry, renderedItemElements } from './bindings.js';

export interface ControlledTransaction<T> {
  prepareCopy(areaId: string, context: CopyItemContext): string | number;
  apply(change: SortableChange): FrameworkSortableChange<T>;
  confirm(change: SortableChange): boolean;
  finish(): void;
  rollback(): void;
  destroy(): void;
}

/** State retained by `apply` so `rollback` can undo only this transaction's moves. */
interface RollbackPlan<T> {
  operation: SortableChange['operation'];
  /** Setter order: destination-first for transfer, change order otherwise. */
  snapshots: readonly BindingSnapshot<T>[];
  /** IDs moved or created by this transaction. */
  movedIds: ReadonlySet<SortableId>;
  /** Area binding that held each moved ID before the transaction. */
  originBinding: ReadonlyMap<SortableId, FrameworkAreaBinding<T>>;
  /** Snapshot object of each moved ID, used only if it disappears everywhere. */
  originItem: ReadonlyMap<SortableId, T>;
  /** Original item IDs of each snapshot binding, used as restore anchors. */
  beforeIds: ReadonlyMap<FrameworkAreaBinding<T>, readonly SortableId[]>;
  /** Area binding that received each moved ID in the applied orders. */
  appliedAreaId: ReadonlyMap<SortableId, string>;
  /**
   * Registry mutations of the affected areas since before the apply snapshot.
   * Released when the plan is finished, replaced or rolled back.
   */
  watch: RegistrationWatch;
}

/** One observation of every affected original binding and current registered area. */
interface Observation<T> {
  itemsByBinding: ReadonlyMap<FrameworkAreaBinding<T>, readonly T[]>;
  /** Original snapshot binding holding a moved ID, detached or registered. */
  originalHolder: ReadonlyMap<SortableId, { binding: FrameworkAreaBinding<T>; item: T }>;
  /** Current registered binding of an affected area holding a moved ID. */
  registeredHolder: ReadonlyMap<SortableId, FrameworkAreaBinding<T>>;
  /** Moved IDs held by a registered area outside the affected areas. */
  elsewhere: ReadonlySet<SortableId>;
  /**
   * After a rollback write only: moved IDs held by two original bindings, at
   * least one of them detached. Only these IDs are blocked.
   */
  conflicts: ReadonlySet<SortableId>;
}

type Location<T> =
  | { kind: 'binding'; binding: FrameworkAreaBinding<T>; item: T }
  | { kind: 'elsewhere' }
  | { kind: 'absent' };

interface Insertion<T> {
  itemId: SortableId;
  /** Binding that held the moved item when rollback started, if any. */
  holder: FrameworkAreaBinding<T> | null;
  item: T;
}

export class ControlledTransaction<T> implements ControlledTransaction<T> {
  private plan: RollbackPlan<T> | null = null;
  /**
   * Watches of `apply` calls that have not published their plan yet, so a
   * synchronous `finish` or `destroy` from application code can release them.
   */
  private readonly pendingWatches = new Set<RegistrationWatch>();
  /** Advanced by `finish` and `destroy`; a pending plan from an older epoch is stale. */
  private lifecycle = 0;
  private preparedCopy: {
    sourceAreaId: string;
    item: T;
    itemId: string | number;
  } | null = null;

  constructor(
    private readonly registry: BindingRegistry<T>,
    private readonly onChange: (change: FrameworkSortableChange<T>) => void,
  ) {}

  prepareCopy(areaId: string, context: CopyItemContext): string | number {
    if (this.preparedCopy !== null) {
      throw new SortableError('INVALID_OPTION');
    }
    const binding = this.requireBinding(areaId);
    const sourceItem = binding.getItems()[context.source.index];
    if (
      context.source.areaId !== areaId
      || sourceItem === undefined
      || binding.getItemId(sourceItem) !== context.itemId
      || binding.copyItem === undefined
    ) {
      throw new SortableError('INVALID_OPTION');
    }
    const item = binding.copyItem(context);
    const itemId = binding.getItemId(item);
    if (typeof itemId !== 'string' && typeof itemId !== 'number') {
      throw new SortableError('MISSING_ITEM_ID');
    }
    if (this.registry.hasItemIdInGroup(binding.group, itemId)) {
      throw new SortableError('DUPLICATE_ITEM_ID');
    }
    this.preparedCopy = { sourceAreaId: areaId, item, itemId };
    return itemId;
  }

  apply(change: SortableChange): FrameworkSortableChange<T> {
    // Registration history starts before the snapshot so rollback can refuse
    // an area that was remounted at any point after it was read.
    const lifecycle = this.lifecycle;
    const watch = this.registry.watch(change.orders.map((order) => order.areaId));
    this.pendingWatches.add(watch);
    let snapshots: readonly BindingSnapshot<T>[];
    let updates: readonly SortableAreaUpdate<T>[];
    let plan: RollbackPlan<T>;
    let enhancedChange: FrameworkSortableChange<T>;
    try {
      snapshots = this.snapshots(change);
      updates = this.updates(change, snapshots);
      // Undo a transfer destination-first: areas backed by one tree must not
      // hold the moved items twice while they are being restored.
      plan = rollbackPlan(
        change,
        change.operation === 'transfer' ? [...snapshots].reverse() : snapshots,
        watch,
      );
      // Reads every change field, including accessors, before publication.
      enhancedChange = {
        ...change,
        updates,
      };
      // A `finish` or `destroy` from application code during the reads above
      // ended this transaction: never publish its plan or write its setters,
      // and never replace a plan a newer `apply` published meanwhile.
      if (this.lifecycle !== lifecycle) {
        throw new SortableError('INVALID_OPTION');
      }
    } catch (error) {
      // A rejected apply keeps any previous plan untouched.
      watch.stop();
      throw error;
    } finally {
      this.pendingWatches.delete(watch);
    }
    this.plan?.watch.stop();
    this.plan = plan;

    try {
      for (const update of updates) {
        const snapshot = snapshots.find(
          (candidate) => candidate.binding.areaId === update.areaId,
        );
        if (snapshot === undefined) {
          throw new SortableError('INVALID_OPTION');
        }
        snapshot.binding.setItems(update.items);
      }
      this.onChange(enhancedChange);
      return enhancedChange;
    } catch (error) {
      try {
        this.rollback();
      } catch {
        // The original callback failure remains the transaction failure.
      }
      throw error;
    }
  }

  confirm(change: SortableChange): boolean {
    for (const order of change.orders) {
      const binding = this.registry.get(order.areaId);
      if (binding === undefined) {
        return false;
      }
      const element = binding.getElement();
      if (element === null) {
        return false;
      }
      const items = binding.getItems();
      if (!sameIds(items.map((item) => binding.getItemId(item)), order.itemIds)) {
        return false;
      }
      const renderedItems = renderedItemElements(binding, element);
      if (renderedItems.length !== items.length) {
        return false;
      }
    }
    return true;
  }

  finish(): void {
    this.lifecycle += 1;
    for (const watch of this.pendingWatches) watch.stop();
    this.pendingWatches.clear();
    this.plan?.watch.stop();
    this.plan = null;
    this.preparedCopy = null;
  }

  /**
   * Undoes only the items this transaction moved. Nonmoved items keep their
   * current objects and order, and moved items keep their current objects.
   * Every affected original binding is still written once, in the original
   * setter order.
   */
  rollback(): void {
    const plan = this.plan;
    this.plan = null;
    this.preparedCopy = null;
    if (plan === null) {
      return;
    }
    try {
      this.rollbackPlan(plan);
    } finally {
      // The watch stays alive through every setter of this rollback, even if a
      // setter finishes, replaces or reenters this transaction.
      plan.watch.stop();
    }
  }

  private rollbackPlan(plan: RollbackPlan<T>): void {
    const { watch } = plan;
    // Replaced now, or registered again at any time since the apply snapshot.
    // A pure unregister does not count.
    const revived = (binding: FrameworkAreaBinding<T>) => (
      this.isReplaced(binding) || watch.hasSuccessfulRegistration(binding.areaId)
    );

    // Preflight: a read, ID or ownership failure rejects before any setter.
    const preflightMutations = watch.mutations;
    const initial = this.observe(plan);
    const removals = new Map<FrameworkAreaBinding<T>, Set<SortableId>>();
    const repositions = new Map<FrameworkAreaBinding<T>, Set<SortableId>>();
    const insertions = new Map<FrameworkAreaBinding<T>, Insertion<T>[]>();
    const isSnapshot = (binding: FrameworkAreaBinding<T>) => (
      plan.snapshots.some((snapshot) => snapshot.binding === binding)
    );
    for (const itemId of plan.movedIds) {
      const location = locate(initial, itemId);
      const origin = plan.originBinding.get(itemId);
      if (location.kind === 'binding') {
        if (location.binding === origin) {
          // A transfer that never left its source stays where it is.
          if (plan.operation === 'reorder' || plan.operation === 'swap') {
            addTo(repositions, origin, itemId);
          }
          continue;
        }
        if (!isSnapshot(location.binding)) continue;
        // A copy has no origin: remove it only from the area it was applied to,
        // never from another affected area the application put it in.
        if (origin === undefined && location.binding.areaId !== plan.appliedAreaId.get(itemId)) {
          continue;
        }
        addTo(removals, location.binding, itemId);
        if (origin !== undefined) {
          pushTo(insertions, origin, { itemId, holder: location.binding, item: location.item });
        }
        continue;
      }
      // An item the application deleted after a cross-area move is restored
      // from its snapshot; a same-area deletion or external relocation is kept.
      if (
        location.kind === 'absent'
        && origin !== undefined
        && plan.appliedAreaId.get(itemId) !== undefined
        && plan.appliedAreaId.get(itemId) !== origin.areaId
      ) {
        pushTo(insertions, origin, {
          itemId,
          holder: null,
          item: plan.originItem.get(itemId) as T,
        });
      }
    }
    // Writing any original binding of a replaced or remounted area, with or
    // without work, could overwrite newer state with a stale list; a registry
    // change during this calculation invalidates it.
    if (
      watch.mutations !== preflightMutations
      || plan.snapshots.some((snapshot) => revived(snapshot.binding))
    ) {
      throw new SortableError('INVALID_OPTION');
    }

    // The first failure wins, including a thrown `null` or `undefined`.
    const failure: { failed: boolean; error: unknown } = { failed: false, error: undefined };
    const fail = (error: unknown) => {
      if (failure.failed) return;
      failure.failed = true;
      failure.error = error;
    };
    let wrote = false;
    for (let index = 0; index < plan.snapshots.length; index += 1) {
      const binding = (plan.snapshots[index] as BindingSnapshot<T>).binding;
      const pending = plan.snapshots.slice(index).map((snapshot) => snapshot.binding);
      // An earlier setter replaced or remounted an area not written yet: stop
      // instead of writing a stale original binding, and report partial state.
      if (pending.some(revived)) {
        fail(new SortableError('INVALID_OPTION'));
        break;
      }
      let next: readonly T[];
      try {
        // Reread right before each setter: earlier setters may have moved,
        // removed, unregistered or replaced areas synchronously.
        const mutations = watch.mutations;
        const current = this.observe(plan, wrote);
        const blocked: SortableId[] = [];
        next = this.nextItems(plan, binding, current, {
          removals: removals.get(binding),
          repositions: repositions.get(binding),
          insertions: insertions.get(binding) ?? [],
        }, blocked);
        // Any register or unregister of an affected area while reading, even
        // an area already written, makes this calculation unprovable.
        if (watch.mutations !== mutations || pending.some(revived)) {
          fail(new SortableError('INVALID_OPTION'));
          break;
        }
        if (blocked.length > 0) {
          fail(new SortableError('DUPLICATE_ITEM_ID'));
        }
      } catch (error) {
        // A failed reread cannot prove any later write is safe.
        fail(error);
        break;
      }
      wrote = true;
      try {
        binding.setItems(next);
      } catch (error) {
        fail(error);
      }
    }
    if (failure.failed) {
      throw failure.error;
    }
  }

  destroy(): void {
    this.finish();
  }

  private snapshots(change: SortableChange): readonly BindingSnapshot<T>[] {
    return this.registry.snapshot(change.orders.map((order) => order.areaId));
  }

  private updates(
    change: SortableChange,
    snapshots: readonly BindingSnapshot<T>[],
  ): readonly SortableAreaUpdate<T>[] {
    const itemById = new Map<string | number, T>();
    for (const snapshot of snapshots) {
      for (const item of snapshot.items) {
        const itemId = snapshot.binding.getItemId(item);
        if (itemById.has(itemId)) throw new SortableError('DUPLICATE_ITEM_ID');
        itemById.set(itemId, item);
      }
    }
    if (change.operation === 'copy') {
      const prepared = this.preparedCopy;
      if (
        prepared === null
        || prepared.sourceAreaId !== change.source.areaId
        || prepared.itemId !== change.itemId
      ) {
        throw new SortableError('INVALID_OPTION');
      }
      itemById.set(prepared.itemId, prepared.item);
    }
    return change.orders.filter((order) => (
      change.operation !== 'copy' || order.areaId !== change.source.areaId
    )).map((order) => {
      const items = order.itemIds.map((itemId) => {
        const item = itemById.get(itemId);
        if (item === undefined) throw new SortableError('INVALID_OPTION');
        return item;
      });
      return { areaId: order.areaId, items };
    });
  }

  /**
   * Reads every affected original binding, including detached or replaced
   * ones, and the current registered binding of each affected area. Each set
   * is validated separately so one value shared by an original binding and its
   * replacement is not counted twice.
   */
  private observe(plan: RollbackPlan<T>, afterWrite = false): Observation<T> {
    const originals = unique(plan.snapshots.map((snapshot) => snapshot.binding));
    const registered = unique(plan.snapshots.flatMap((snapshot) => {
      const binding = this.registry.get(snapshot.binding.areaId);
      return binding === undefined ? [] : [binding];
    }));
    const itemsByBinding = new Map<FrameworkAreaBinding<T>, readonly T[]>();
    for (const binding of [...originals, ...registered]) {
      if (!itemsByBinding.has(binding)) itemsByBinding.set(binding, binding.getItems());
    }
    // Before the first write every duplicate fails closed. After a write, a
    // moved ID that a detached original binding still holds is a known conflict
    // for that ID only; any other duplicate, missing ID or read failure throws.
    const conflicts = new Set<SortableId>();
    const originalHolder = indexItems(originals, itemsByBinding, afterWrite
      ? (itemId, previous, next) => {
        if (
          !plan.movedIds.has(itemId)
          || (this.registry.get(previous.areaId) === previous
            && this.registry.get(next.areaId) === next)
        ) {
          return false;
        }
        conflicts.add(itemId);
        return true;
      }
      : undefined);
    for (const itemId of conflicts) originalHolder.delete(itemId);
    const registeredIndex = indexItems(registered, itemsByBinding);
    const groups = unique([...originals, ...registered].map((binding) => binding.group));
    const registeredHolder = new Map<SortableId, FrameworkAreaBinding<T>>();
    const elsewhere = new Set<SortableId>();
    for (const itemId of plan.movedIds) {
      let inGroup = false;
      for (const group of groups) {
        // Scans and validates every registered area of the group.
        if (this.registry.hasItemIdInGroup(group, itemId)) inGroup = true;
      }
      const holder = registeredIndex.get(itemId);
      if (holder !== undefined) registeredHolder.set(itemId, holder.binding);
      else if (inGroup) elsewhere.add(itemId);
    }
    return { itemsByBinding, originalHolder, registeredHolder, elsewhere, conflicts };
  }

  /** True when another binding is now registered for the binding's area. */
  private isReplaced(binding: FrameworkAreaBinding<T>): boolean {
    const current = this.registry.get(binding.areaId);
    return current !== undefined && current !== binding;
  }

  private nextItems(
    plan: RollbackPlan<T>,
    binding: FrameworkAreaBinding<T>,
    current: Observation<T>,
    work: {
      removals: ReadonlySet<SortableId> | undefined;
      repositions: ReadonlySet<SortableId> | undefined;
      insertions: readonly Insertion<T>[];
    },
    blocked: SortableId[],
  ): readonly T[] {
    const kept: T[] = [];
    const restores: { itemId: SortableId; item: T }[] = [];
    for (const item of current.itemsByBinding.get(binding) as readonly T[]) {
      const itemId = binding.getItemId(item);
      if (work.repositions?.has(itemId)) restores.push({ itemId, item });
      else if (!work.removals?.has(itemId)) kept.push(item);
    }
    for (const insertion of work.insertions) {
      const { itemId } = insertion;
      if (current.conflicts.has(itemId)) {
        // A detached original binding and another original binding both hold
        // it: keep whatever the current binding has and report the conflict.
        blocked.push(itemId);
        continue;
      }
      const original = current.originalHolder.get(itemId);
      const registered = current.registeredHolder.get(itemId);
      if (original === undefined && registered === undefined && !current.elsewhere.has(itemId)) {
        // Absent everywhere: the earlier removal took effect.
        restores.push({ itemId, item: insertion.item });
      } else if (original?.binding === binding) {
        // Already back in its origin; keep the current copy only.
      } else if (
        original !== undefined
        && original.binding === insertion.holder
        && registered === original.binding
        && this.registry.get(original.binding.areaId) === original.binding
        && !plan.watch.hasSuccessfulRegistration(original.binding.areaId)
      ) {
        // Approved delayed reflection: the same continuously registered
        // destination has not rendered its queued removal yet. A remount, even
        // of the same binding object, breaks that continuity.
        restores.push({ itemId, item: original.item });
      } else {
        // Relocated by an earlier setter, or still held by a detached or
        // replaced binding: inserting would duplicate the item.
        blocked.push(itemId);
      }
    }
    return restoreAtAnchors(
      binding,
      kept,
      restores,
      plan.beforeIds.get(binding) ?? [],
    );
  }

  private requireBinding(areaId: string): FrameworkAreaBinding<T> {
    const binding = this.registry.get(areaId);
    if (binding === undefined) {
      throw new SortableError('INVALID_OPTION');
    }
    return binding;
  }
}

function rollbackPlan<T>(
  change: SortableChange,
  snapshots: readonly BindingSnapshot<T>[],
  watch: RegistrationWatch,
): RollbackPlan<T> {
  const movedIds = new Set<SortableId>(change.itemIds ?? [change.itemId]);
  if (change.operation === 'swap') movedIds.add(change.swapItemId);
  const beforeIds = new Map<FrameworkAreaBinding<T>, readonly SortableId[]>();
  const beforeAreaId = new Map<SortableId, string>();
  for (const snapshot of snapshots) {
    const itemIds = snapshot.items.map((item) => snapshot.binding.getItemId(item));
    beforeIds.set(snapshot.binding, itemIds);
    for (const itemId of itemIds) beforeAreaId.set(itemId, snapshot.binding.areaId);
  }
  const appliedAreaId = new Map<SortableId, string>();
  for (const order of change.orders) {
    for (const itemId of order.itemIds) {
      appliedAreaId.set(itemId, order.areaId);
      // Any actual membership change belongs to this transaction too.
      if (beforeAreaId.get(itemId) !== order.areaId) movedIds.add(itemId);
    }
  }
  const originBinding = new Map<SortableId, FrameworkAreaBinding<T>>();
  const originItem = new Map<SortableId, T>();
  for (const snapshot of snapshots) {
    const itemIds = beforeIds.get(snapshot.binding) as readonly SortableId[];
    itemIds.forEach((itemId, index) => {
      if (!movedIds.has(itemId)) return;
      originBinding.set(itemId, snapshot.binding);
      originItem.set(itemId, snapshot.items[index] as T);
    });
  }
  return {
    operation: change.operation,
    snapshots,
    movedIds,
    originBinding,
    originItem,
    beforeIds,
    appliedAreaId,
    watch,
  };
}

/** Classifies a moved ID at rollback preflight; ambiguous ownership throws. */
function locate<T>(observation: Observation<T>, itemId: SortableId): Location<T> {
  const original = observation.originalHolder.get(itemId);
  const registered = observation.registeredHolder.get(itemId);
  const elsewhere = observation.elsewhere.has(itemId);
  if (original !== undefined) {
    if ((registered !== undefined && registered !== original.binding) || elsewhere) {
      throw new SortableError('DUPLICATE_ITEM_ID');
    }
    return { kind: 'binding', binding: original.binding, item: original.item };
  }
  return registered !== undefined || elsewhere ? { kind: 'elsewhere' } : { kind: 'absent' };
}

function indexItems<T>(
  bindings: readonly FrameworkAreaBinding<T>[],
  itemsByBinding: ReadonlyMap<FrameworkAreaBinding<T>, readonly T[]>,
  /** Returns true to tolerate a duplicate as a known per-ID conflict. */
  tolerate?: (
    itemId: SortableId,
    previous: FrameworkAreaBinding<T>,
    next: FrameworkAreaBinding<T>,
  ) => boolean,
): Map<SortableId, { binding: FrameworkAreaBinding<T>; item: T }> {
  const index = new Map<SortableId, { binding: FrameworkAreaBinding<T>; item: T }>();
  for (const binding of bindings) {
    for (const item of itemsByBinding.get(binding) as readonly T[]) {
      const itemId = binding.getItemId(item);
      if (typeof itemId !== 'string' && typeof itemId !== 'number') {
        throw new SortableError('MISSING_ITEM_ID');
      }
      const previous = index.get(itemId);
      if (previous !== undefined) {
        if (tolerate?.(itemId, previous.binding, binding) === true) continue;
        throw new SortableError('DUPLICATE_ITEM_ID');
      }
      index.set(itemId, { binding, item });
    }
  }
  return index;
}

/**
 * Inserts restored items in original order after their nearest surviving
 * preceding original item, else before the nearest following one, else at the
 * clamped original index. Kept items never move.
 */
function restoreAtAnchors<T>(
  binding: FrameworkAreaBinding<T>,
  kept: readonly T[],
  restores: readonly { itemId: SortableId; item: T }[],
  beforeIds: readonly SortableId[],
): readonly T[] {
  const items = [...kept];
  const itemIds = kept.map((item) => binding.getItemId(item));
  const ordered = [...restores].sort(
    (left, right) => beforeIds.indexOf(left.itemId) - beforeIds.indexOf(right.itemId),
  );
  for (const { itemId, item } of ordered) {
    const originalIndex = beforeIds.indexOf(itemId);
    let position = -1;
    for (let index = originalIndex - 1; index >= 0 && position < 0; index -= 1) {
      const anchor = itemIds.indexOf(beforeIds[index] as SortableId);
      if (anchor >= 0) position = anchor + 1;
    }
    for (
      let index = originalIndex + 1;
      index < beforeIds.length && position < 0;
      index += 1
    ) {
      const anchor = itemIds.indexOf(beforeIds[index] as SortableId);
      if (anchor >= 0) position = anchor;
    }
    if (position < 0) position = Math.min(Math.max(originalIndex, 0), items.length);
    items.splice(position, 0, item);
    itemIds.splice(position, 0, itemId);
  }
  return items;
}

function unique<V>(values: readonly V[]): V[] {
  return [...new Set(values)];
}

function addTo<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const values = map.get(key) ?? new Set<V>();
  values.add(value);
  map.set(key, values);
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const values = map.get(key) ?? [];
  values.push(value);
  map.set(key, values);
}

function sameIds(
  left: readonly (string | number)[],
  right: readonly (string | number)[],
): boolean {
  return left.length === right.length && left.every((itemId, index) => itemId === right[index]);
}
