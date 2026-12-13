let activePointerId: number | undefined;

// Browsers assign their own pointer IDs, so fixtures must reuse the one from the active drag.
document.addEventListener('pointerdown', (event) => { activePointerId = event.pointerId; }, true);

export function cancelActivePointer(): void {
  if (activePointerId === undefined) throw new Error('No pointer has been pressed');
  document.dispatchEvent(new PointerEvent('pointercancel', { pointerId: activePointerId, bubbles: true }));
}
