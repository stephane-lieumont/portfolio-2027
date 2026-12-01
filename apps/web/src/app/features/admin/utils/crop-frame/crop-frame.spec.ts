import { describe, expect, it } from 'vitest';

import { cropOf, viewOf } from './crop-frame';

const FRAME = { width: 400, height: 300 };

describe('viewOf', () => {
  it('covers the frame at zoom 1, the image centred', () => {
    const view = viewOf({ width: 1600, height: 900 }, FRAME, 1, { x: 0.5, y: 0.5 });
    expect(view.width).toBeCloseTo(1600 / 3);
    expect(view.height).toBe(300);
    expect(view.top).toBe(0);
    expect(view.left).toBeCloseTo(-(1600 / 3 - 400) / 2);
  });

  it('never lets the frame show past an edge', () => {
    const view = viewOf({ width: 1600, height: 900 }, FRAME, 1, { x: 0, y: 1 });
    expect(view.left).toBe(0);
    expect(view.top).toBe(0);
    expect(view.centre.x).toBeCloseTo(0.375);
  });
});

describe('cropOf', () => {
  it('gives the 4:3 part the frame shows, in fractions of the image', () => {
    const whole = cropOf(viewOf({ width: 1600, height: 900 }, FRAME, 1, { x: 0, y: 0.5 }));
    expect(whole).toEqual({ x: 0, y: 0, width: 0.75, height: 1 });
    const zoomed = cropOf(viewOf({ width: 1200, height: 900 }, FRAME, 2, { x: 1, y: 1 }));
    expect(zoomed).toEqual({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
  });
});
