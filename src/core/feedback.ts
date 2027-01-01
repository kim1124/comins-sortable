import { SortableError } from './errors.js';
import { fixedFeedbackLayout, fixedFeedbackMover } from './feedback-position.js';
import type {
  PointerSnapshot,
  SortablePlaceholderOptions,
  SortableDragOverlayOptions,
  SortableFeedbackContext,
  SortableFeedbackHandle,
  SortableFeedbackRenderer,
} from './model.js';
import type { SortablePlatform } from './platform.js';

const FEEDBACK_PROPERTIES = [
  'boxSizing',
  'display',
  'height',
  'left',
  'margin',
  'pointerEvents',
  'position',
  'top',
  'transform',
  'transition',
  'width',
  'zIndex',
] as const;

type FeedbackProperty = (typeof FEEDBACK_PROPERTIES)[number];

const MOVED_PROPERTIES = ['left', 'top', 'transform'] as const;

// A shorthand reads as empty while only some of its parts are set, and writing it back
// clears those parts, so they are kept one by one as well.
const SHORTHAND_PARTS = {
  margin: ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'],
  transition: [
    'transitionProperty', 'transitionDuration', 'transitionTimingFunction', 'transitionDelay', 'transitionBehavior',
  ],
} as const;

// These act as `0` and `none`, but the application does not write them this way. Its own
// `margin: 0` or `transition: none` is then not taken for the value of the drag.
const NO_MARGIN = '0em';
const NO_TRANSITION = '--comins-sortable-none calc(0ms) cubic-bezier(0, 0, 1, 1) calc(0ms)';

type StyleProperty = FeedbackProperty | (typeof SHORTHAND_PARTS)[keyof typeof SHORTHAND_PARTS][number];

const SHORTHANDS = Object.keys(SHORTHAND_PARTS) as (keyof typeof SHORTHAND_PARTS)[];
const STYLE_PROPERTIES: readonly StyleProperty[] = [
  ...FEEDBACK_PROPERTIES,
  ...SHORTHANDS.flatMap((shorthand) => SHORTHAND_PARTS[shorthand]),
];

export interface SortableFeedback {
  readonly placeholder: Element;
  render(): void;
  update?(context: Omit<SortableFeedbackContext, 'container'>): void;
  /** Note the focus inside the source before a change can reinsert it. */
  rememberFocus(): void;
  move(pointer: PointerSnapshot): void;
  /** Run a drag callback. Styles that it writes to the source last only for the drag. */
  runCallback(callback: () => void): void;
  place(parent: Element, before: Element | null): void;
  clear(): void;
  setVisible(visible: boolean): void;
  setRejection(reason: 'disabled' | 'not-accepted' | 'nested-cycle' | null): void;
  rollback(): void;
  destroy(): void;
}

interface StyledElement extends Element {
  style: CSSStyleDeclaration;
}

export function createFeedback(
  source: Element,
  platform: SortablePlatform,
  options: SortablePlaceholderOptions = {},
  mode: 'move' | 'copy' = 'move',
  rendering?: { overlay?: SortableDragOverlayOptions; context: Omit<SortableFeedbackContext, 'container'> },
): SortableFeedback {
  const styledSource = asStyledElement(source);
  const overlayRenderer = rendering?.overlay?.render;
  if (isTableLayoutItem(source) && (options.render !== undefined || overlayRenderer !== undefined)) {
    throw new SortableError('INVALID_OPTION');
  }
  const detachedPreview = overlayRenderer !== undefined || mode === 'copy' || isTableLayoutItem(source);
  const dragElement = overlayRenderer !== undefined
    ? source.ownerDocument.createElement('div')
    : detachedPreview ? createDragPreview(source) : source;
  const previewParent = detachedPreview ? source.ownerDocument.body : null;
  if (detachedPreview && previewParent === null) {
    throw new SortableError('INVALID_ELEMENT');
  }
  const styledDragElement = asStyledElement(dragElement);
  const placeholder = source.ownerDocument.createElement(source.tagName);
  const styledPlaceholder = asStyledElement(placeholder);
  const rect = source.getBoundingClientRect();
  const sourceStyle = platform.window.getComputedStyle(source);
  const { display: sourceDisplay, verticalAlign: sourceAlign } = sourceStyle;
  // The margins of the item where the drag starts, read before the drag writes its own.
  const sourceMargins = placeholderMargins(sourceDisplay, sourceStyle);
  let displayParent: Element | null = null;
  let setsDisplay = false;
  // The placeholder has the tag of the item but not its classes, so a link that is styled
  // as a block would leave an inline placeholder, which has no height.
  const followSourceDisplay = (parent: Element): void => {
    if (parent === displayParent) return;
    displayParent = parent;
    if (setsDisplay) {
      // The styles of this area apply to the placeholder without the previous choice.
      styledPlaceholder.style.display = '';
      styledPlaceholder.style.verticalAlign = '';
      setsDisplay = false;
    }
    const current = platform.window.getComputedStyle(placeholder).display;
    const display = placeholderDisplay(sourceDisplay, current);
    if (display === null) return;
    // Leave a display that the application chose for the placeholder class. When it is the
    // default of the tag, only an element with another default shows that it was chosen.
    const probe = source.ownerDocument.createElement(current.startsWith('inline') ? 'div' : 'span');
    parent.insertBefore(probe, placeholder);
    const placeholderClassName = placeholder.className;
    const isChosenFor = (element: Element): boolean => {
      element.className = placeholderClassName;
      const withClass = platform.window.getComputedStyle(element).display;
      element.className = '';
      return platform.window.getComputedStyle(element).display !== withClass;
    };
    const chosen = isChosenFor(placeholder) || isChosenFor(probe);
    placeholder.className = placeholderClassName;
    probe.remove();
    if (chosen) return;
    styledPlaceholder.style.display = display;
    setsDisplay = true;
    // An empty inline block sits on the baseline and would make its line taller.
    if (display === 'inline-block') {
      styledPlaceholder.style.verticalAlign = sourceAlign === 'baseline' ? 'top' : sourceAlign;
    }
  };
  const fixedLayout = fixedFeedbackLayout(source, previewParent ?? source.parentElement, platform.window);
  const width = fixedLayout?.width || rect.width;
  const height = fixedLayout?.height || rect.height;
  const originalStyles = Object.fromEntries(
    STYLE_PROPERTIES.map((property) => [property, styledSource.style[property]]),
  ) as Record<StyleProperty, string>;
  const hadDraggingAttribute = source.hasAttribute('data-comins-sortable-dragging');
  const draggingAttribute = source.getAttribute('data-comins-sortable-dragging');
  const hadRejectionAttribute = source.hasAttribute('data-comins-sortable-rejection');
  const rejectionAttribute = source.getAttribute('data-comins-sortable-rejection');
  const originalParent = source.parentElement;
  const originalNext = source.nextSibling;
  let focusTarget: Element | null = null;
  // Reinserting the source drops the focus inside it, so remember the latest one.
  const rememberFocus = (): void => {
    const focused = source.ownerDocument.activeElement;
    if (focused !== null && source.contains(focused)) focusTarget = focused;
  };
  rememberFocus();
  let disposed = false;
  // The value feedback last wrote for each source property. A different current value
  // was written by the application meanwhile and must survive cleanup.
  const writtenStyles = {} as Record<StyleProperty, string>;
  const rememberWrittenStyles = (properties: readonly StyleProperty[]): void => {
    for (const property of properties) writtenStyles[property] = styledSource.style[property];
  };
  const isApplicationStyle = (property: StyleProperty): boolean => (
    styledSource.style[property] !== writtenStyles[property]
  );
  // Take over what the application wrote since the last record as the value to restore.
  const keepApplicationStyles = (properties: readonly StyleProperty[]): void => {
    const changed = new Set(properties.filter(isApplicationStyle));
    for (const shorthand of SHORTHANDS) {
      const parts: readonly StyleProperty[] = SHORTHAND_PARTS[shorthand];
      // Without any part the application removed the whole value or wrote a CSS variable.
      if (!parts.some((part) => changed.has(part)) || parts.every((part) => !styledSource.style[part])) continue;
      // The drag cannot mark the behavior part, so it does not tell whether all were written.
      if (parts.every((part) => changed.has(part) || part === 'transitionBehavior')) {
        changed.add(shorthand);
        for (const part of parts) changed.add(part);
        continue;
      }
      // Otherwise the parts describe the value. Only an original variable stays as well,
      // because its own parts read as empty; the changed parts are written over it.
      changed.delete(shorthand);
      if (!originalStyles[shorthand].includes('var(')) originalStyles[shorthand] = '';
    }
    for (const property of changed) originalStyles[property] = styledSource.style[property];
  };
  let callbackRunning = false;
  const restoreStyles = (): void => {
    if (!callbackRunning) keepApplicationStyles(STYLE_PROPERTIES);
    const restore = (property: StyleProperty): void => {
      if (styledSource.style[property] !== originalStyles[property]) {
        styledSource.style[property] = originalStyles[property];
      }
    };
    FEEDBACK_PROPERTIES.forEach(restore);
    for (const shorthand of SHORTHANDS) {
      for (const part of SHORTHAND_PARTS[shorthand]) {
        // An empty part would clear a shorthand that holds a CSS variable.
        if (originalStyles[part] || !originalStyles[shorthand]) restore(part);
      }
    }
  };

  placeholder.classList.add('comins-sortable__placeholder');
  for (const className of placeholderClassNames(options.className)) {
    placeholder.classList.add(className);
  }
  placeholder.setAttribute('data-comins-sortable-placeholder', '');
  placeholder.setAttribute(
    'data-comins-sortable-placeholder-preset',
    options.preset ?? 'default',
  );
  placeholder.setAttribute('aria-hidden', 'true');
  placeholder.setAttribute('inert', '');
  styledPlaceholder.style.pointerEvents = 'none';
  styledPlaceholder.style.boxSizing = 'border-box';
  styledPlaceholder.style.width = `${width}px`;
  styledPlaceholder.style.height = `${height}px`;
  // The placeholder has no classes of the item, so it lacks the margin that spaces the
  // items. Only these properties are written; the zero-specificity rule of `styles.css`
  // turns them into margins, so any rule of the application for the placeholder wins.
  MARGIN_SIDES.forEach((side, index) => {
    styledPlaceholder.style.setProperty(`--comins-sortable-item-margin-${side}`, sourceMargins[index]!);
  });

  if (detachedPreview && mode === 'move') {
    styledSource.style.display = 'none';
  }

  if (overlayRenderer !== undefined) {
    dragElement.setAttribute('data-comins-sortable-overlay', '');
    dragElement.setAttribute('aria-hidden', 'true');
    dragElement.setAttribute('inert', '');
  }
  dragElement.setAttribute('data-comins-sortable-dragging', '');
  styledDragElement.style.boxSizing = 'border-box';
  styledDragElement.style.width = `${detachedPreview ? rect.width : width}px`;
  styledDragElement.style.height = `${detachedPreview ? rect.height : height}px`;
  styledDragElement.style.left = `${rect.left}px`;
  styledDragElement.style.top = `${rect.top}px`;
  styledDragElement.style.margin = NO_MARGIN;
  styledDragElement.style.pointerEvents = 'none';
  styledDragElement.style.position = 'fixed';
  styledDragElement.style.transform = 'translate(0px, 0px)';
  styledDragElement.style.transition = NO_TRANSITION;
  styledDragElement.style.zIndex = '2147483647';
  if (detachedPreview) {
    // The snapshot is already in viewport units; inherited min/max sizes must
    // not resize a preview detached from a scaled source container.
    styledDragElement.style.minWidth = '0';
    styledDragElement.style.minHeight = '0';
    styledDragElement.style.maxWidth = 'none';
    styledDragElement.style.maxHeight = 'none';
    previewParent?.appendChild(dragElement);
  }

  const moveFixed = fixedLayout === null ? null : fixedFeedbackMover(styledDragElement, rect, detachedPreview);
  rememberWrittenStyles(STYLE_PROPERTIES);

  const renderers: Array<{ render: SortableFeedbackRenderer; container: HTMLElement; handle?: SortableFeedbackHandle }> = [];
  const addRenderer = (host: Element, render: SortableFeedbackRenderer | undefined): void => {
    if (render === undefined) return;
    const container = source.ownerDocument.createElement('div');
    host.appendChild(container);
    renderers.push({ render, container });
  };
  addRenderer(placeholder, options.render);
  addRenderer(dragElement, overlayRenderer);
  let currentContext = rendering?.context;
  let rendered = false;
  const contextFor = (container: HTMLElement): SortableFeedbackContext => {
    if (currentContext === undefined) throw new SortableError('INVALID_OPTION');
    return Object.freeze({
      ...currentContext,
      container,
      itemIds: Object.freeze([...currentContext.itemIds]),
      source: Object.freeze({ ...currentContext.source }),
      destination: currentContext.destination === null ? null : Object.freeze({ ...currentContext.destination }),
    });
  };

  const destroy = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    const errors: unknown[] = [];
    // Mark disposed before consumer callbacks so cancel/destroy can safely reenter.
    for (const renderer of renderers) {
      try { renderer.handle?.destroy(); } catch (error) { errors.push(error); }
      renderer.handle = undefined;
    }
    placeholder.remove();
    if (detachedPreview) {
      dragElement.remove();
    }
    if (mode === 'move') {
      restoreStyles();
      if (hadDraggingAttribute) {
        source.setAttribute('data-comins-sortable-dragging', draggingAttribute ?? '');
      } else {
        source.removeAttribute('data-comins-sortable-dragging');
      }
      if (hadRejectionAttribute) {
        source.setAttribute('data-comins-sortable-rejection', rejectionAttribute ?? '');
      } else {
        source.removeAttribute('data-comins-sortable-rejection');
      }
    }
    // Return focus only when moving the source dropped it. Focus that the application
    // or the user placed elsewhere during the drag stays there.
    const focused = source.ownerDocument.activeElement;
    if (isFocusable(focusTarget) && (focused === null || focused === source.ownerDocument.body)) {
      focusTarget.focus({ preventScroll: true });
    }
    if (errors.length > 0) throw errors[0];
  };

  return {
    placeholder,
    render() {
      if (disposed || rendered) return;
      rendered = true;
      for (const renderer of renderers) {
        if (disposed) break;
        const handle = renderer.render(contextFor(renderer.container));
        if (handle !== undefined && (
          typeof handle !== 'object' || handle === null || 'then' in handle
          || typeof handle.destroy !== 'function'
          || (handle.update !== undefined && typeof handle.update !== 'function')
        )) throw new SortableError('INVALID_OPTION');
        // A renderer may cancel synchronously before its handle is returned.
        if (disposed) handle?.destroy();
        else renderer.handle = handle || undefined;
      }
    },
    update: renderers.length === 0 ? undefined : (context) => {
      if (disposed) return;
      const previous = currentContext;
      currentContext = context;
      if (previous?.destination?.areaId === context.destination?.areaId
        && previous?.destination?.index === context.destination?.index
        && previous?.rejection === context.rejection) return;
      for (const renderer of renderers) {
        if (disposed) break;
        renderer.handle?.update?.(contextFor(renderer.container));
      }
    },
    rememberFocus,
    move(pointer) {
      if (!detachedPreview) keepApplicationStyles(MOVED_PROPERTIES);
      if (moveFixed !== null) moveFixed(pointer.deltaX, pointer.deltaY);
      else styledDragElement.style.transform = `translate(${pointer.deltaX}px, ${pointer.deltaY}px)`;
      if (!detachedPreview) rememberWrittenStyles(MOVED_PROPERTIES);
    },
    runCallback(callback) {
      if (disposed) {
        callback();
        return;
      }
      keepApplicationStyles(STYLE_PROPERTIES);
      rememberWrittenStyles(STYLE_PROPERTIES);
      callbackRunning = true;
      try {
        callback();
      } finally {
        callbackRunning = false;
        if (!disposed) rememberWrittenStyles(STYLE_PROPERTIES);
      }
    },
    place(parent, before) {
      parent.insertBefore(placeholder, before);
      followSourceDisplay(parent);
    },
    clear() {
      placeholder.remove();
    },
    setVisible(visible) {
      // Keep the spacer in flow so leaving a scroll edge cannot shrink its range.
      styledPlaceholder.style.visibility = visible ? '' : 'hidden';
    },
    setRejection(reason) {
      if (reason !== null) {
        dragElement.setAttribute('data-comins-sortable-rejection', reason);
      } else if (hadRejectionAttribute) {
        dragElement.setAttribute('data-comins-sortable-rejection', rejectionAttribute ?? '');
      } else {
        dragElement.removeAttribute('data-comins-sortable-rejection');
      }
    },
    rollback() {
      rememberFocus();
      // Roll back only within the source/destination owned by this gesture.
      // The consumer may have relocated the source while handling onChange.
      const currentParent = source.parentElement;
      if (mode === 'move' && originalParent !== null && currentParent !== null
        && (currentParent === originalParent || currentParent === placeholder.parentElement)) {
        const before = originalNext !== null && originalNext.parentNode === originalParent
          ? originalNext
          : null;
        originalParent.insertBefore(source, before);
      }
      destroy();
    },
    destroy,
  };
}

function createDragPreview(source: Element): Element {
  const preview = source.cloneNode(true) as Element;
  sanitizeDragPreview(preview);
  preview.setAttribute('aria-hidden', 'true');
  preview.setAttribute('inert', '');
  return preview;
}

function isTableLayoutItem(source: Element): boolean {
  return source.tagName === 'TR' || source.tagName === 'TH' || source.tagName === 'TD';
}

function sanitizeDragPreview(element: Element): void {
  // Detached previews must not join the source's native radio group.
  if (element.tagName === 'INPUT' && element.getAttribute('type')?.toLowerCase() === 'radio') {
    element.removeAttribute('name');
  }
  element.removeAttribute('id');
  element.removeAttribute('data-comins-sortable-item');
  element.removeAttribute('data-sortable-id');
  element.removeAttribute('data-comins-sortable-rejection');
  for (const child of Array.from(element.children)) {
    sanitizeDragPreview(child);
  }
}

function placeholderClassNames(className: string | undefined): readonly string[] {
  return className === undefined ? [] : className.trim().split(/\s+/).filter(Boolean);
}

const MARGIN_SIDES = ['top', 'right', 'bottom', 'left'] as const;
const MARGIN_PROPERTIES = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const;

/** The margins that space an item of this display from the items next to it, in side order. */
function placeholderMargins(display: string, style: CSSStyleDeclaration): readonly string[] {
  // Table parts have no margins, and the vertical margins of an inline box take no space.
  const spaced: readonly number[] = /^(?:table-|ruby|contents$|none$)/.test(display)
    ? []
    : display === 'inline' ? [1, 3] : [0, 1, 2, 3];
  return MARGIN_PROPERTIES.map((property, index) => (spaced.includes(index) && style[property]) || '0px');
}

/** The display that gives the placeholder the box of the item, or null when it has one. */
function placeholderDisplay(source: string, placeholder: string): string | null {
  const isInline = (display: string): boolean => display.startsWith('inline');
  if (/^(?:block|flex|grid|flow-root|list-item|table)$/.test(source)) {
    return isInline(placeholder) ? 'block' : null;
  }
  if (/^inline-/.test(source)) return /^inline-/.test(placeholder) ? null : 'inline-block';
  return null;
}

function asStyledElement(element: Element): StyledElement {
  if (!('style' in element)) {
    throw new SortableError('INVALID_ELEMENT');
  }
  return element as StyledElement;
}

function isFocusable(element: Element | null): element is Element & { focus(options?: FocusOptions): void } {
  return element !== null && 'focus' in element && typeof element.focus === 'function';
}
