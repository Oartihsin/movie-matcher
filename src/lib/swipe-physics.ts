export const FLING_VELOCITY = 800;

export type SwipeDirection = -1 | 0 | 1;

export function resolveSwipeDirection(
  translationX: number,
  velocityX: number,
  threshold: number
): SwipeDirection {
  'worklet';

  const isFling = Math.abs(velocityX) >= FLING_VELOCITY;
  if (!isFling && Math.abs(translationX) < threshold) return 0;
  if (isFling) return velocityX > 0 ? 1 : -1;
  return translationX > 0 ? 1 : -1;
}

export function getSwipeExitDuration(velocityX: number): number {
  'worklet';

  return Math.max(150, 230 - Math.min(Math.abs(velocityX) / 20, 80));
}
