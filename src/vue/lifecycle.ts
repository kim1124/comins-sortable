import { SortableError } from '../core/errors.js';
import type {
  CopyItem,
  DragContext,
  ItemKey,
  SortableAreaOptions,
  SortableAnimation,
  SortableDirection,
  SortableGroup,
  SortableId,
  SortableParentLocation,
  SortablePlaceholderOptions,
  SortableDragOverlayOptions,
} from '../core/model.js';
import type { FrameworkAreaBinding } from '../framework/bindings.js';
import { createPositionalItemIdReader, itemKeyChanged, rememberItemKey, resolveItemId, type ItemKeyUse } from '../framework/item-key.js';
import type { VueSortableController } from './context.js';

export interface VueAreaLifecycleProps<T> {
  areaId: string;
  group?: SortableGroup;
  modelValue: readonly T[];
  itemKey: ItemKey<T>;
  direction?: SortableDirection;
  disabled?: boolean;
  handle?: string;
  ignore?: string;
  activationDistance?: number;
  emptyInsertThreshold?: number;
  swapThreshold?: number;
  invertSwap?: boolean;
  swap?: boolean;
  multiDrag?: boolean;
  selectedClass?: string;
  autoScroll?: boolean;
  accept?: (context: DragContext) => boolean;
  copyItem?: CopyItem<T>;
  animation?: SortableAnimation;
  placeholder?: SortablePlaceholderOptions;
  dragOverlay?: SortableDragOverlayOptions;
  parent?: SortableParentLocation;
}

export interface VueAreaLifecycle<T> {
  update(props: VueAreaLifecycleProps<T>): void;
  setElement(element: HTMLElement | null): void;
  dispose(): void;
}

export function createVueAreaLifecycle<T>(options: {
  controller?: VueSortableController<T> | null;
  createController?(): VueSortableController<T>;
  props: () => VueAreaLifecycleProps<T>;
  emitModelValue(items: readonly T[]): void;
}): VueAreaLifecycle<T> {
  let props = options.props();
  let element: HTMLElement | null = null;
  let controller = options.controller ?? null;
  let ownsController = false;
  let unregister: (() => void) | null = null;
  let registeredOptions: SortableAreaOptions | null = null;
  // After a refused update the registration still has the previous key, but the new items.
  let refused: { itemKey: ItemKey<T>; applied: ItemKey<T> } | null = null;
  let keyRefused = false;
  const readableProps = (): VueAreaLifecycleProps<T> => (
    refused?.itemKey === props.itemKey ? { ...props, itemKey: refused.applied } : props
  );
  const createReader = () => itemIdForElement(() => element, readableProps);
  let readItemId = createReader();
  // Vue mutates one props object, so keep what the last applied key was.
  let appliedKey = rememberItemKey(keyUse(props));

  const ensureController = (): VueSortableController<T> => {
    if (controller !== null) return controller;
    if (options.createController === undefined) throw new SortableError('INVALID_ELEMENT');
    controller = options.createController();
    ownsController = true;
    return controller;
  };
  const disposeRegistration = (): void => {
    unregister?.();
    unregister = null;
    registeredOptions = null;
  };
  const register = (): void => {
    if (element === null || unregister !== null) return;
    const binding = createBinding(readableProps, () => element, options.emitModelValue);
    const nextOptions = areaOptions(props, readItemId);
    unregister = ensureController().registerArea(element, binding, nextOptions);
    registeredOptions = nextOptions;
  };

  return {
    update(nextProps) {
      const areaChanged = registeredOptions !== null && registeredOptions.areaId !== nextProps.areaId;
      props = nextProps;
      refused = null;
      if (areaChanged) {
        disposeRegistration();
        register();
        appliedKey = rememberItemKey(keyUse(props));
        keyRefused = false;
        return;
      }
      const previousReader = readItemId;
      // New item objects cannot be compared, so a refused key is checked until one is accepted.
      const keyChanged = itemKeyChanged(appliedKey, keyUse(props))
        || (keyRefused && appliedKey.itemKey !== props.itemKey);
      // Core validates IDs only when the reader changes, so replace it with the key.
      if (keyChanged) readItemId = createReader();
      const nextOptions = areaOptions(props, readItemId);
      if (unregister !== null && registeredOptions !== null) {
        if (keyChanged || !sameOptions(registeredOptions, nextOptions)) {
          try {
            ensureController().updateArea(props.areaId, nextOptions);
          } catch (error) {
            readItemId = previousReader;
            if (keyChanged) {
              refused = { itemKey: props.itemKey, applied: appliedKey.itemKey };
              keyRefused = true;
            }
            throw error;
          }
          registeredOptions = nextOptions;
        } else if (nextOptions.animation !== false && nextOptions.animation !== undefined) {
          ensureController().refreshArea?.(props.areaId);
        }
      }
      register();
      appliedKey = rememberItemKey(keyUse(props));
      keyRefused = false;
    },
    setElement(nextElement) {
      if (element === nextElement) return;
      disposeRegistration();
      element = nextElement;
      if (element === null && ownsController) {
        controller?.destroy();
        controller = null;
        ownsController = false;
        return;
      }
      register();
    },
    dispose() {
      this.setElement(null);
    },
  };
}

function keyUse<T>({ modelValue, itemKey }: VueAreaLifecycleProps<T>): ItemKeyUse<T> {
  return { items: modelValue, itemKey };
}

function createBinding<T>(
  getProps: () => VueAreaLifecycleProps<T>,
  getElement: () => HTMLElement | null,
  emitModelValue: (items: readonly T[]) => void,
): FrameworkAreaBinding<T> {
  const initial = getProps();
  return {
    areaId: initial.areaId,
    get group() {
      const group = getProps().group;
      return typeof group === 'string' ? group : group?.name ?? '';
    },
    getItems: () => getProps().modelValue,
    getItemId: (item) => resolveItemId(item, getProps().itemKey),
    // v-model supports mutable refs; rollback may supply a readonly/frozen input.
    setItems: (items) => emitModelValue([...items]),
    getElement,
    getItemElements: () => {
      const area = getElement();
      return area === null ? [] : sortableChildren(area);
    },
    copyItem: (context) => {
      const current = getProps();
      const item = current.modelValue[context.source.index];
      if (item === undefined || current.copyItem === undefined) {
        throw new SortableError('INVALID_OPTION');
      }
      return current.copyItem(item, context);
    },
  };
}

export function itemIdForElement<T>(
  getArea: () => HTMLElement | null,
  getProps: () => VueAreaLifecycleProps<T>,
): (element: Element) => SortableId {
  return createPositionalItemIdReader(getArea, sortableChildren, () => {
    const { modelValue, itemKey } = getProps();
    return { items: modelValue, itemKey };
  });
}

function sortableChildren(area: HTMLElement): Element[] {
  return Array.from(area.children).filter(
    (child) => child.hasAttribute('data-comins-sortable-item'),
  );
}

function areaOptions<T>(
  props: VueAreaLifecycleProps<T>,
  getItemId: (element: Element) => SortableId,
): SortableAreaOptions {
  return {
    areaId: props.areaId, group: props.group, item: '[data-comins-sortable-item]', getItemId,
    direction: props.direction, disabled: props.disabled, handle: props.handle, ignore: props.ignore,
    activationDistance: props.activationDistance, emptyInsertThreshold: props.emptyInsertThreshold,
    swapThreshold: props.swapThreshold, invertSwap: props.invertSwap, swap: props.swap,
    multiDrag: props.multiDrag, selectedClass: props.selectedClass,
    autoScroll: props.autoScroll, animation: props.animation, placeholder: props.placeholder, dragOverlay: props.dragOverlay,
    parent: props.parent, accept: props.accept,
  };
}

function sameOptions(left: SortableAreaOptions, right: SortableAreaOptions): boolean {
  return left.areaId === right.areaId && left.group === right.group && left.direction === right.direction
    && left.disabled === right.disabled && left.handle === right.handle && left.ignore === right.ignore
    && left.activationDistance === right.activationDistance
    && left.emptyInsertThreshold === right.emptyInsertThreshold && left.autoScroll === right.autoScroll
    && left.swapThreshold === right.swapThreshold && left.invertSwap === right.invertSwap
    && left.swap === right.swap && left.multiDrag === right.multiDrag
    && left.selectedClass === right.selectedClass
    && sameAnimation(left.animation, right.animation)
    && left.placeholder?.preset === right.placeholder?.preset
    && left.placeholder?.className === right.placeholder?.className
    && left.placeholder?.render === right.placeholder?.render
    && left.dragOverlay?.render === right.dragOverlay?.render
    && left.parent?.areaId === right.parent?.areaId && left.parent?.itemId === right.parent?.itemId
    && left.accept === right.accept;
}

function sameAnimation(
  left: SortableAreaOptions['animation'],
  right: SortableAreaOptions['animation'],
): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || left === null || typeof right !== 'object' || right === null) return false;
  return left.duration === right.duration && left.easing === right.easing;
}
