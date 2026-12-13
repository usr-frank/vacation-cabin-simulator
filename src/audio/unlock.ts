// iOS Safari audio unlock, after the first time.
//
// The first "Enter Cabin" tap creates and resumes the AudioContext. Later, iOS can
// leave it suspended or "interrupted" (a phone call, Siri, the screen locking, another
// app taking the speaker), and `resume()` from a visibilitychange handler is not a user
// gesture, so it may quietly fail. This keeps a light listener on the page: the next
// tap or key press while the context isn't running resumes it.

/** The bit of an AudioContext this needs (so tests can pass a stand-in). */
export interface ResumableContext {
  readonly state: AudioContextState | 'interrupted';
  resume(): Promise<void>;
}

/** Gestures iOS accepts for resuming audio. */
const GESTURES = ['pointerdown', 'touchend', 'keydown'] as const;

/**
 * Resumes `ctx` on the next user gesture whenever it isn't running (and the page is
 * visible). Returns a function that removes the listeners.
 */
export function keepAudioAlive(
  ctx: ResumableContext,
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  isHidden: () => boolean = () => typeof document !== 'undefined' && document.hidden,
): () => void {
  const onGesture = (): void => {
    if (ctx.state !== 'running' && !isHidden()) void ctx.resume().catch(() => undefined);
  };
  for (const type of GESTURES) target.addEventListener(type, onGesture, { capture: true });
  return () => {
    for (const type of GESTURES) target.removeEventListener(type, onGesture, { capture: true });
  };
}
