import { forwardRef, useCallback, useImperativeHandle } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
  Extrapolation,
  Easing,
  FadeIn,
} from 'react-native-reanimated';
import { getSwipeExitDuration, resolveSwipeDirection } from '../lib/swipe-physics';

interface Props {
  onSwipe: (liked: boolean) => void;
  children: React.ReactNode;
}

export interface SwipeableCardHandle {
  swipe: (liked: boolean) => void;
}

export const SwipeableCard = forwardRef<SwipeableCardHandle, Props>(
  function SwipeableCard({ onSwipe, children }, ref) {
    const { width } = useWindowDimensions();
    const swipeThreshold = Math.min(120, width * 0.3);
    const swipeOutX = width * 1.5;
    const translateX = useSharedValue(0);
    const translateY = useSharedValue(0);
    const isAnimatingOut = useSharedValue(false);

    const triggerSwipe = useCallback(
      (liked: boolean) => {
        onSwipe(liked);
      },
      [onSwipe]
    );

    const animateOut = (liked: boolean, velocityX = 0) => {
      'worklet';
      if (isAnimatingOut.value) return;
      isAnimatingOut.value = true;
      translateX.value = withTiming(
        liked ? swipeOutX : -swipeOutX,
        {
          duration: getSwipeExitDuration(velocityX),
          easing: Easing.out(Easing.cubic),
        },
        (finished) => {
          if (finished) runOnJS(triggerSwipe)(liked);
        }
      );
    };

    useImperativeHandle(ref, () => ({ swipe: animateOut }), [swipeOutX, triggerSwipe]);

    const panGesture = Gesture.Pan()
      .activeOffsetX([-16, 16])
      .failOffsetY([-12, 12])
      .onUpdate((event) => {
        if (!isAnimatingOut.value) {
          translateX.value = event.translationX;
          translateY.value = event.translationY * 0.15;
        }
      })
      .onEnd((event) => {
        const direction = resolveSwipeDirection(
          event.translationX,
          event.velocityX,
          swipeThreshold
        );
        if (direction !== 0) animateOut(direction === 1, event.velocityX);
      })
      .onFinalize(() => {
        if (!isAnimatingOut.value) {
          translateX.value = withSpring(0, { damping: 18, stiffness: 220 });
          translateY.value = withSpring(0, { damping: 18, stiffness: 220 });
        }
      });

    const cardStyle = useAnimatedStyle(() => {
      const rotate = interpolate(
        translateX.value,
        [-width, 0, width],
        [-8, 0, 8],
        Extrapolation.CLAMP
      );
      return {
        transform: [
          { translateX: translateX.value },
          { translateY: translateY.value },
          { rotate: `${rotate}deg` },
        ],
      };
    });

    const likeStyle = useAnimatedStyle(() => ({
      opacity: interpolate(
        translateX.value,
        [0, swipeThreshold],
        [0, 1],
        Extrapolation.CLAMP
      ),
    }));

    const nopeStyle = useAnimatedStyle(() => ({
      opacity: interpolate(
        translateX.value,
        [-swipeThreshold, 0],
        [1, 0],
        Extrapolation.CLAMP
      ),
    }));

    return (
      <GestureDetector gesture={panGesture}>
        <Animated.View entering={FadeIn.duration(160)} style={[styles.container, cardStyle]}>
          <Animated.View pointerEvents="none" style={[styles.overlayLabel, styles.likeLabel, likeStyle]}>
            <Animated.Text style={[styles.overlayText, styles.likeText]}>
              LIKE
            </Animated.Text>
          </Animated.View>

          <Animated.View pointerEvents="none" style={[styles.overlayLabel, styles.nopeLabel, nopeStyle]}>
            <Animated.Text style={[styles.overlayText, styles.nopeText]}>
              NOPE
            </Animated.Text>
          </Animated.View>

          {children}
        </Animated.View>
      </GestureDetector>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  overlayLabel: {
    position: 'absolute',
    top: 80,
    zIndex: 50,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 3,
    borderRadius: 8,
  },
  likeLabel: {
    left: 24,
    borderColor: '#4ecdc4',
  },
  nopeLabel: {
    right: 24,
    borderColor: '#ff6b6b',
  },
  overlayText: {
    fontSize: 28,
    fontWeight: '800',
  },
  likeText: {
    color: '#4ecdc4',
  },
  nopeText: {
    color: '#ff6b6b',
  },
});
