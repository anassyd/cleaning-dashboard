import { Stack } from 'expo-router';

/** Transparent scenes so the root gradient backdrop shows behind the auth screens. */
export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}
