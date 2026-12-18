import { useEffect } from 'react';
import { View, StyleSheet, Platform, useWindowDimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';

function ShimmerOverlay({ cardWidth }: { cardWidth: number }) {
  const translateX = useSharedValue(-cardWidth);

  useEffect(() => {
    translateX.value = withRepeat(
      withTiming(cardWidth, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
      -1
    );
  }, [cardWidth]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <Animated.View style={[StyleSheet.absoluteFill, animatedStyle]}>
        <LinearGradient
          colors={['transparent', 'rgba(255,255,255,0.06)', 'transparent']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

export function SkeletonCard() {
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width - 48, 382);

  return (
    <View style={styles.wrapper}>
      {/* Poster placeholder */}
      <View style={[styles.poster, { width: cardWidth, height: cardWidth * 1.5 }]}>
        <ShimmerOverlay cardWidth={cardWidth} />
      </View>

      {/* Title placeholder */}
      <View style={styles.infoSection}>
        <View style={[styles.block, { width: '70%', height: 24 }]}>
          <ShimmerOverlay cardWidth={cardWidth} />
        </View>

        {/* Badges row */}
        <View style={styles.badgesRow}>
          <View style={[styles.block, { width: 48, height: 18 }]}>
            <ShimmerOverlay cardWidth={cardWidth} />
          </View>
          <View style={[styles.block, { width: 40, height: 18 }]}>
            <ShimmerOverlay cardWidth={cardWidth} />
          </View>
          <View style={[styles.block, { width: 56, height: 18 }]}>
            <ShimmerOverlay cardWidth={cardWidth} />
          </View>
        </View>

        {/* Genre chips */}
        <View style={styles.badgesRow}>
          <View style={[styles.block, { width: 64, height: 22, borderRadius: 11 }]}>
            <ShimmerOverlay cardWidth={cardWidth} />
          </View>
          <View style={[styles.block, { width: 72, height: 22, borderRadius: 11 }]}>
            <ShimmerOverlay cardWidth={cardWidth} />
          </View>
          <View style={[styles.block, { width: 56, height: 22, borderRadius: 11 }]}>
            <ShimmerOverlay cardWidth={cardWidth} />
          </View>
        </View>

        {/* Description lines */}
        <View style={[styles.block, { width: '100%', height: 12, marginTop: 12 }]}>
          <ShimmerOverlay cardWidth={cardWidth} />
        </View>
        <View style={[styles.block, { width: '90%', height: 12 }]}>
          <ShimmerOverlay cardWidth={cardWidth} />
        </View>
        <View style={[styles.block, { width: '75%', height: 12 }]}>
          <ShimmerOverlay cardWidth={cardWidth} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    paddingTop: Platform.OS === 'ios' ? 12 : 8,
    paddingHorizontal: 24,
  },
  poster: {
    borderRadius: 20,
    backgroundColor: '#292524',
    alignSelf: 'center',
    overflow: 'hidden',
  },
  infoSection: {
    paddingTop: 16,
    gap: 8,
  },
  badgesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  block: {
    backgroundColor: '#292524',
    borderRadius: 6,
    overflow: 'hidden',
  },
});
