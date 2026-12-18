import {
  FLING_VELOCITY,
  getSwipeExitDuration,
  resolveSwipeDirection,
} from '../src/lib/swipe-physics';

describe('swipe physics', () => {
  it.each([
    [130, 0, 1],
    [-130, 0, -1],
    [119, 0, 0],
    [-119, 0, 0],
    [20, FLING_VELOCITY, 1],
    [-20, -FLING_VELOCITY, -1],
    [100, -FLING_VELOCITY, -1],
  ])('resolves translation %i and velocity %i to %i', (translation, velocity, expected) => {
    expect(resolveSwipeDirection(translation, velocity, 120)).toBe(expected);
  });

  it('keeps exit animations responsive and faster for flings', () => {
    expect(getSwipeExitDuration(0)).toBe(230);
    expect(getSwipeExitDuration(FLING_VELOCITY)).toBeLessThan(230);
    expect(getSwipeExitDuration(100_000)).toBe(150);
  });
});
