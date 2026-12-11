/**
 * rAF loop that fully stops while the tab is hidden (iOS thermal/battery rule).
 * `onVisibilityChange` lets callers suspend audio etc. at the same time.
 */
export function startLoop(
  tick: (dt: number) => void,
  onVisibilityChange: (hidden: boolean) => void,
): () => void {
  let frame = 0;
  let last = performance.now();

  const run = (now: number): void => {
    const dt = Math.min((now - last) / 1000, 0.1); // clamp after stalls
    last = now;
    tick(dt);
    frame = requestAnimationFrame(run);
  };

  const handleVisibility = (): void => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else if (frame === 0) {
      last = performance.now();
      frame = requestAnimationFrame(run);
    }
    onVisibilityChange(document.hidden);
  };

  document.addEventListener('visibilitychange', handleVisibility);
  frame = requestAnimationFrame(run);

  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', handleVisibility);
  };
}
