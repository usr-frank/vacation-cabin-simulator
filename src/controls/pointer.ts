/** setPointerCapture throws if the pointer is already gone (fast taps, synthetic events). */
export function capturePointer(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Capture is a nicety (keeps drags alive outside the element); safe to skip.
  }
}
