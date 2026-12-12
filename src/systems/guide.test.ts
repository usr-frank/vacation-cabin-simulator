import { describe, expect, it } from 'vitest';
import {
  BINDER_PAGES,
  BINDER_SIGNOFF,
  createGuide,
  currentNudge,
  dismissGuide,
  guideProgress,
  markSeen,
  NUDGE_COPY,
  sanitizeGuide,
  type GuideFacts,
} from './guide';

const nothing: GuideFacts = { firewood: 0, stoveLogs: 0, litToday: false, inside: false };

describe('first-day guide', () => {
  it('starts with the woodpile nudge', () => {
    expect(currentNudge(createGuide())).toBe('firewood');
  });

  it('offers one nudge at a time, in order, as the player does each thing', () => {
    let g = createGuide();
    g = guideProgress(g, { ...nothing, firewood: 2 });
    expect(currentNudge(g)).toBe('inside');
    g = guideProgress(g, { ...nothing, firewood: 2, inside: true });
    expect(currentNudge(g)).toBe('hearth');
    g = guideProgress(g, { ...nothing, firewood: 1, stoveLogs: 1, litToday: true, inside: true });
    expect(currentNudge(g)).toBeUndefined();
    expect(g.seenSteps).toEqual(['firewood', 'inside', 'hearth']);
  });

  it('remembers steps once done, even after the firewood is burned', () => {
    const g = guideProgress(createGuide(), { ...nothing, firewood: 1 });
    expect(currentNudge(guideProgress(g, nothing))).toBe('inside');
  });

  it('opening the binder counts for the hearth step (after the earlier ones)', () => {
    let g = markSeen(createGuide(), 'binder');
    g = guideProgress(g, nothing);
    // Opening the binder means the player is inside, so every step is done.
    expect(currentNudge(g)).toBeUndefined();
  });

  it('a later step implies the earlier ones (walking in before stacking wood)', () => {
    const g = guideProgress(createGuide(), { ...nothing, inside: true });
    expect(g.seenSteps).toEqual(['firewood', 'inside']);
  });

  it('returns the same object when nothing changes, so callers can skip saving', () => {
    const g = guideProgress(createGuide(), { ...nothing, firewood: 1 });
    expect(guideProgress(g, { ...nothing, firewood: 3 })).toBe(g);
    expect(markSeen(g, 'firewood')).toBe(g);
    const d = dismissGuide(g);
    expect(dismissGuide(d)).toBe(d);
  });

  it('a dismissed guide shows no nudges at all', () => {
    expect(currentNudge(dismissGuide(createGuide()))).toBeUndefined();
  });

  it('never mutates its input', () => {
    const g = Object.freeze({ dismissed: false, seenSteps: Object.freeze([]) as never[] });
    expect(() => guideProgress(g, { ...nothing, litToday: true })).not.toThrow();
    expect(() => markSeen(g, 'binder')).not.toThrow();
    expect(() => dismissGuide(g)).not.toThrow();
  });

  it('repairs guides from disk', () => {
    expect(sanitizeGuide(undefined)).toEqual(createGuide());
    expect(sanitizeGuide({ dismissed: true, seenSteps: ['hearth', 'hearth', 'x', 4] })).toEqual({
      dismissed: true,
      seenSteps: ['hearth'],
    });
  });
});

describe('welcome binder copy', () => {
  const allCopy = [
    ...BINDER_PAGES.flatMap((p) => [p.title, p.intro, ...p.notes.flat()]),
    BINDER_SIGNOFF,
    ...Object.values(NUDGE_COPY),
  ].join(' ');

  it('has the four pages, in order', () => {
    expect(BINDER_PAGES.map((p) => p.title)).toEqual([
      'Getting around',
      'Around the clearing',
      'Inside the cabin',
      'Take your time',
    ]);
  });

  it('keeps each note short enough to scan on a phone', () => {
    for (const page of BINDER_PAGES) {
      expect(page.notes.length).toBeLessThanOrEqual(5);
      for (const [what, how] of page.notes) {
        expect(what.length).toBeLessThanOrEqual(18);
        expect(how.length).toBeLessThanOrEqual(80);
      }
    }
  });

  it('stays analog: no screens, apps, timers or meters', () => {
    expect(allCopy).not.toMatch(
      /\b(app|apps|screen\s?time|notification|phone|laptop|wi-?fi|timer|hurry|level up|meter|energy|hunger|xp)\b/i,
    );
  });
});
