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
import { createPositionalItemIdReader, itemKeyChanged, resolveItemId } from '../framework/item-key.js';
import type { ReactSortableController } from './context.js';

export interface ReactAreaLifecycleProps<T> {
  areaId: string;
  group?: SortableGroup;
  items: readonly T[];
  itemKey: ItemKey<T>;
  onItemsChange(items: readonly T[]): void;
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

export interface ReactAreaLifecycle<T> {
  /** Publish committed props to readers without updating the Core registration. */
  sync(props: ReactAreaLifecycleProps<T>): void;
  update(props: ReactAreaLifecycleProps<T>): void;
  setElement(element: HTMLElement | null): void;
  dispose(): void;
}

export function createReactAreaLifecycle<T>(options: {
  controller?: ReactSortableController<T> | null;
  createController?(): ReactSortableController<T>;
  props: ReactAreaLifecycleProps<T>;
}): ReactAreaLifecycle<T> {
  let props = options.props;
  // `props` may already be synced; compare changes with the last applied props.
  let appliedProps = options.props;
  let element: HTMLElement | null = null;
  let controller = options.controller ?? null;
  let ownsController = false;
  let unregister: (() => void) | null = null;
  let registeredOptions: SortableAreaOptions | null = null;
  // After a refused update the registration still has the previous key, but the new items.
  let refused: { itemKey: ItemKey<T>; applied: ItemKey<T> } | null = null;
  let keyRefused = false;
  const readableProps = (): ReactAreaLifecycleProps<T> => (
    refused?.itemKey === props.itemKey ? { ...props, itemKey: refused.applied } : props
  );
  const createReader = () => itemIdForElement(() => element, readableProps);
  let readItemId = createReader();

  const ensureController = (): ReactSortableController<T> => {
    if (controller !== null) {
      return controller;
    }
    if (options.createController === undefined) {
      throw new SortableError('INVALID_ELEMENT');
    }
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
    if (element === null || unregister !== null) {
      return;
    }
    const binding = createBinding(readableProps, () => element);
    const nextOptions = areaOptions(props, readItemId);
    unregister = ensureController().registerArea(element, binding, nextOptions);
    registeredOptions = nextOptions;
  };

  return {
    sync(nextProps) {
      refused = null;
      props = nextProps;
    },
    update(nextProps) {
      const areaChanged = appliedProps.areaId !== nextProps.areaId;
      const itemsChanged = appliedProps.items !== nextProps.items;
      // New item objects cannot be compared, so a refused key is checked until one is accepted.
      const keyChanged = itemKeyChanged(appliedProps, nextProps)
        || (keyRefused && appliedProps.itemKey !== nextProps.itemKey);
      const previousProps = appliedProps;
      refused = null;
      props = nextProps;
      appliedProps = nextProps;
      if (areaChanged) {
        disposeRegistration();
        register();
        keyRefused = false;
        return;
      }
      const previousReader = readItemId;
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
              refused = { itemKey: nextProps.itemKey, applied: previousProps.itemKey };
              keyRefused = true;
            }
            appliedProps = previousProps;
            throw error;
          }
          registeredOptions = nextOptions;
        } else if (itemsChanged && nextOptions.animation !== false && nextOptions.animation !== undefined) {
          const currentController = ensureController();
          currentController.refreshArea?.(props.areaId);
        }
      }
      register();
      keyRefused = false;
    },
    setElement(nextElement) {
      if (element === nextElement) {
        return;
      }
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

function createBinding<T>(
  getProps: () => ReactAreaLifecycleProps<T>,
  getElement: () => HTMLElement | null,
): FrameworkAreaBinding<T> {
  const initial = getProps();
  return {
    areaId: initial.areaId,
    get group() {
      const group = getProps().group;
      return typeof group === 'string' ? group : group?.name ?? '';
    },
    getItems: () => getProps().items,
    getItemId: (item) => resolveItemId(item, getProps().itemKey),
    setItems: (items) => getProps().onItemsChange(items),
    getElement,
    getItemElements: () => {
      const area = getElement();
      return area === null ? [] : sortableChildren(area);
    },
    copyItem: (context) => {
      const current = getProps();
      const item = current.items[context.source.index];
      if (item === undefined || current.copyItem === undefined) {
        throw new SortableError('INVALID_OPTION');
      }
      return current.copyItem(item, context);
    },
  };
}

export function itemIdForElement<T>(
  getArea: () => HTMLElement | null,
  getProps: () => ReactAreaLifecycleProps<T>,
): (element: Element) => SortableId {
  return createPositionalItemIdReader(getArea, sortableChildren, getProps);
}

function sortableChildren(area: HTMLElement): Element[] {
  return Array.from(area.children).filter(
    (child) => child.hasAttribute('data-comins-sortable-item'),
  );
}

function areaOptions<T>(
  props: ReactAreaLifecycleProps<T>,
  getItemId: (element: Element) => SortableId,
): SortableAreaOptions {
  return {
    areaId: props.areaId,
    group: props.group,
    item: '[data-comins-sortable-item]',
    getItemId,
    direction: props.direction,
    disabled: props.disabled,
    handle: props.handle,
    ignore: props.ignore,
    activationDistance: props.activationDistance,
    emptyInsertThreshold: props.emptyInsertThreshold,
    swapThreshold: props.swapThreshold,
    invertSwap: props.invertSwap,
    swap: props.swap,
    multiDrag: props.multiDrag,
    selectedClass: props.selectedClass,
    autoScroll: props.autoScroll,
    animation: props.animation,
    placeholder: props.placeholder,
    dragOverlay: props.dragOverlay,
    parent: props.parent,
    accept: props.accept,
  };
}

function sameOptions(left: SortableAreaOptions, right: SortableAreaOptions): boolean {
  return left.areaId === right.areaId
    && left.group === right.group
    && left.direction === right.direction
    && left.disabled === right.disabled
    && left.handle === right.handle
    && left.ignore === right.ignore
    && left.activationDistance === right.activationDistance
    && left.emptyInsertThreshold === right.emptyInsertThreshold
    && left.swapThreshold === right.swapThreshold
    && left.invertSwap === right.invertSwap
    && left.swap === right.swap
    && left.multiDrag === right.multiDrag
    && left.selectedClass === right.selectedClass
    && left.autoScroll === right.autoScroll
    && sameAnimation(left.animation, right.animation)
    && left.placeholder?.preset === right.placeholder?.preset
    && left.placeholder?.className === right.placeholder?.className
    && left.placeholder?.render === right.placeholder?.render
    && left.dragOverlay?.render === right.dragOverlay?.render
    && left.parent?.areaId === right.parent?.areaId
    && left.parent?.itemId === right.parent?.itemId
    && left.accept === right.accept;
}

function sameAnimation(
  left: SortableAreaOptions['animation'],
  right: SortableAreaOptions['animation'],
): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || left === null || typeof right !== 'object' || right === null) {
    return false;
  }
  return left.duration === right.duration && left.easing === right.easing;
}
