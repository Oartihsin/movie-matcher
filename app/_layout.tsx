import { useFonts } from 'expo-font';
import { Redirect, Slot, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View, StyleSheet, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';

import { useAuth } from '../src/hooks/useAuth';

export { ErrorBoundary } from 'expo-router';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, fontError] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });
  const { isAuthenticated, isProfileComplete, loading } = useAuth();
  const segments = useSegments();

  useEffect(() => {
    if (fontError) throw fontError;
  }, [fontError]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) return null;

  const inAuthGroup = segments[0] === '(auth)';

  if (!loading && !isAuthenticated && !inAuthGroup) {
    return <Redirect href="/(auth)/login" />;
  }
  if (!loading && isAuthenticated && !isProfileComplete && !segments.some((segment) => segment === 'onboarding')) {
    return <Redirect href="/(auth)/onboarding" />;
  }
  if (!loading && isAuthenticated && isProfileComplete && inAuthGroup) {
    return <Redirect href="/" />;
  }
  const content = (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <Slot />
      {loading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator color="#e94560" size="large" />
        </View>
      )}
    </GestureHandlerRootView>
  );

  // On web, constrain to mobile-like width for a phone app feel
  if (Platform.OS === 'web') {
    return (
      <View style={styles.webOuter}>
        <View style={styles.webInner}>{content}</View>
      </View>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  webOuter: {
    flex: 1,
    backgroundColor: '#0c0a09',
    alignItems: 'center',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#1c1917',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  webInner: {
    flex: 1,
    width: '100%',
    maxWidth: 430,
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? {
          boxShadow: '0 0 40px rgba(0,0,0,0.5)',
        }
      : {}),
  },
});
