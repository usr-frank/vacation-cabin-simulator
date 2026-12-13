import { describe, expect, it } from 'vitest';
import { keepAudioAlive, type ResumableContext } from './unlock';

function fakeContext(state: ResumableContext['state']) {
  const ctx = {
    state,
    resumes: 0,
    resume() {
      ctx.resumes++;
      ctx.state = 'running';
      return Promise.resolve();
    },
  };
  return ctx;
}

describe('keeping iOS audio alive', () => {
  it('resumes an interrupted context on the next tap', () => {
    const page = new EventTarget();
    const ctx = fakeContext('interrupted');
    keepAudioAlive(ctx, page, () => false);
    page.dispatchEvent(new Event('pointerdown'));
    expect(ctx.resumes).toBe(1);
    page.dispatchEvent(new Event('touchend'));
    expect(ctx.resumes).toBe(1); // running again: nothing more to do
  });

  it('resumes a suspended context on a key press too', () => {
    const page = new EventTarget();
    const ctx = fakeContext('suspended');
    keepAudioAlive(ctx, page, () => false);
    page.dispatchEvent(new Event('keydown'));
    expect(ctx.resumes).toBe(1);
  });

  it('leaves a hidden page quiet, and stops listening once removed', () => {
    const page = new EventTarget();
    const ctx = fakeContext('suspended');
    let hidden = true;
    const stop = keepAudioAlive(ctx, page, () => hidden);
    page.dispatchEvent(new Event('pointerdown'));
    expect(ctx.resumes).toBe(0);
    stop();
    hidden = false;
    page.dispatchEvent(new Event('pointerdown'));
    expect(ctx.resumes).toBe(0);
  });
});
