import { Stack } from 'expo-router';

export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: '#1a1a2e' },
        headerTintColor: '#fff',
        contentStyle: { backgroundColor: '#16213e' },
      }}
    >
      <Stack.Screen
        name="index"
        options={{ title: 'Home', headerShown: false }}
      />
      <Stack.Screen
        name="profile"
        options={{ title: 'Profile' }}
      />
      <Stack.Screen
        name="connections/index"
        options={{ title: 'Connections' }}
      />
      <Stack.Screen
        name="connections/[connectionId]"
        options={{ title: 'Matches' }}
      />
      <Stack.Screen
        name="user/[username]"
        options={{ title: 'Profile' }}
      />
    </Stack>
  );
}
