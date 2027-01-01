import { SortableError } from '../core/errors.js';
import type { CopyItemContext, SortableId } from '../core/model.js';

export interface FrameworkAreaBinding<T> {
  areaId: string;
  group: string;
  getItems(): readonly T[];
  getItemId(item: T): SortableId;
  setItems(items: readonly T[]): void;
  getElement(): Element | null;
  getItemElements?(): readonly Element[];
  copyItem?(context: CopyItemContext): T;
}

export interface BindingSnapshot<T> {
  binding: FrameworkAreaBinding<T>;
  items: readonly T[];
}

interface BindingRecord<T> {
  token: symbol;
  binding: FrameworkAreaBinding<T>;
}

/**
 * Internal, short-lived record of registry mutations for a bounded set of area
 * IDs. It never calls back into application code.
 */
export interface RegistrationWatch {
  /** Register and effective unregister mutations of watched areas so far. */
  readonly mutations: number;
  /** True when a watched area was successfully registered since the watch began. */
  hasSuccessfulRegistration(areaId: string): boolean;
  /** Releases the record. Repeated calls are no-ops. */
  stop(): void;
}

interface WatchRecord {
  areaIds: ReadonlySet<string>;
  registered: Set<string>;
  mutations: number;
}

export class BindingRegistry<T> {
  private readonly bindings = new Map<string, BindingRecord<T>>();
  private readonly watches = new Set<WatchRecord>();

  get size(): number {
    return this.bindings.size;
  }

  /** Number of unreleased registration watches; internal instrumentation. */
  get activeWatchCount(): number {
    return this.watches.size;
  }

  register(binding: FrameworkAreaBinding<T>): () => void {
    const areaId = binding.areaId;
    if (this.bindings.has(areaId)) {
      throw new SortableError('DUPLICATE_AREA_ID');
    }

    this.scanGroups(new Set([binding.group]), binding);
    const token = Symbol(areaId);
    this.bindings.set(areaId, { token, binding });
    this.record(areaId, true);
    return () => {
      if (this.bindings.get(areaId)?.token === token) {
        this.bindings.delete(areaId);
        this.record(areaId, false);
      }
    };
  }

  unregister(areaId: string): void {
    if (this.bindings.delete(areaId)) this.record(areaId, false);
  }

  /** Starts recording registry mutations of the given area IDs. */
  watch(areaIds: Iterable<string>): RegistrationWatch {
    const record: WatchRecord = {
      areaIds: new Set(areaIds),
      registered: new Set(),
      mutations: 0,
    };
    this.watches.add(record);
    return {
      get mutations() {
        return record.mutations;
      },
      hasSuccessfulRegistration: (areaId) => record.registered.has(areaId),
      stop: () => {
        this.watches.delete(record);
      },
    };
  }

  private record(areaId: string, registered: boolean): void {
    for (const watch of this.watches) {
      if (!watch.areaIds.has(areaId)) continue;
      watch.mutations += 1;
      if (registered) watch.registered.add(areaId);
    }
  }

  get(areaId: string): FrameworkAreaBinding<T> | undefined {
    return this.bindings.get(areaId)?.binding;
  }

  snapshot(areaIds: readonly string[]): readonly BindingSnapshot<T>[] {
    const records = areaIds.map((areaId) => this.requireRecord(areaId));
    const itemsByBinding = this.scanGroups(
      new Set(records.map((record) => record.binding.group)),
    );
    return records.map((record) => ({
      binding: record.binding,
      items: itemsByBinding.get(record.binding) as readonly T[],
    }));
  }

  validateElements(): void {
    for (const record of this.bindings.values()) {
      const element = record.binding.getElement();
      const items = record.binding.getItems();
      if (element === null) {
        throw new SortableError('INVALID_ELEMENT');
      }
      const directChildren = renderedItemElements(record.binding, element);
      if (directChildren.length !== items.length) {
        throw new SortableError('INVALID_ELEMENT');
      }
    }
  }

  hasItemIdInGroup(group: string, itemId: SortableId): boolean {
    const itemsByBinding = this.scanGroups(new Set([group]));
    for (const [binding, items] of itemsByBinding) {
      if (items.some((item) => this.itemId(binding, item) === itemId)) {
        return true;
      }
    }
    return false;
  }

  private scanGroups(
    groups: ReadonlySet<string>,
    candidate?: FrameworkAreaBinding<T>,
  ): Map<FrameworkAreaBinding<T>, readonly T[]> {
    const itemsByBinding = new Map<FrameworkAreaBinding<T>, readonly T[]>();
    const bindings: FrameworkAreaBinding<T>[] = [];
    const read = (binding: FrameworkAreaBinding<T>): void => {
      const items = binding.getItems();
      itemsByBinding.set(binding, items);
      bindings.push(binding);
    };

    for (const record of this.bindings.values()) {
      if (groups.has(record.binding.group)) {
        read(record.binding);
      }
    }
    if (candidate !== undefined) {
      read(candidate);
    }

    const itemIdsByGroup = new Map<string, Set<SortableId>>();
    for (const binding of bindings) {
      const items = itemsByBinding.get(binding) as readonly T[];
      let itemIds = itemIdsByGroup.get(binding.group);
      if (itemIds === undefined) {
        itemIds = new Set<SortableId>();
        itemIdsByGroup.set(binding.group, itemIds);
      }
      for (const item of items) {
        const itemId = this.itemId(binding, item);
        if (itemIds.has(itemId)) {
          throw new SortableError('DUPLICATE_ITEM_ID');
        }
        itemIds.add(itemId);
      }
    }
    return itemsByBinding;
  }

  private itemId(binding: FrameworkAreaBinding<T>, item: T): SortableId {
    const itemId = binding.getItemId(item);
    if (typeof itemId !== 'string' && typeof itemId !== 'number') {
      throw new SortableError('MISSING_ITEM_ID');
    }
    return itemId;
  }

  private requireRecord(areaId: string): BindingRecord<T> {
    const record = this.bindings.get(areaId);
    if (record === undefined) {
      throw new SortableError('INVALID_OPTION');
    }
    return record;
  }
}

export function renderedItemElements<T>(
  binding: FrameworkAreaBinding<T>,
  element: Element,
): readonly Element[] {
  return binding.getItemElements?.() ?? Array.from(element.children).filter(
    (child) => !child.hasAttribute('data-comins-sortable-placeholder'),
  );
}
