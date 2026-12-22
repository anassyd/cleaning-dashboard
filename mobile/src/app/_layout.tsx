import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button, Screen, Text } from '@/components/ui';
import { Backdrop } from '@/components/ui/Backdrop';
import { useSyncTriggers } from '@/features/sync/useSyncTriggers';
import { hydrateLanguage, t } from '@/lib/i18n';
import { logger } from '@/lib/logger';
import { ServicesProvider, createServices, type Services } from '@/lib/services';
import { useSessionStore } from '@/lib/stores';
import { hydrateThemeMode, useColorSchemeResolved, useColors } from '@/theme/theme';
import { spacing } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {
  // Already hidden (fast refresh): nothing to do.
});

export default function RootLayout() {
  const [services, setServices] = useState<Services | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [created] = await Promise.all([createServices(), hydrateThemeMode(), hydrateLanguage()]);
        // Crash safety first: syncing → pending, stale drafts → pending (OFFLINE §5).
        await created.engine.recover();
        await created.session.restore();
        const userId = created.session.userId;
        if (userId) await created.roomsCache.load(userId);
        if (alive) setServices(created);
      } catch (error: unknown) {
        logger.error('start-up failed', { error: String(error) });
        if (alive) setFatal(error instanceof Error ? error.message : t('root.startError'));
      } finally {
        await SplashScreen.hideAsync().catch(() => undefined);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (fatal) return <StartupError message={fatal} />;
  if (!services) return null;

  return (
    <SafeAreaProvider>
      <ServicesProvider services={services}>
        <QueryClientProvider client={services.queryClient}>
          <RootStack services={services} />
        </QueryClientProvider>
      </ServicesProvider>
    </SafeAreaProvider>
  );
}

function RootStack({ services }: { services: Services }) {
  const colors = useColors();
  const scheme = useColorSchemeResolved();
  const status = useSessionStore((state) => state.status);
  const userId = useSessionStore((state) => state.user?.id ?? null);
  const signedIn = status === 'signedIn';
  useSyncTriggers(services, signedIn);

  useEffect(() => {
    if (userId) void services.roomsCache.load(userId);
  }, [services, userId]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Backdrop />
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(app)" />
          {/* Modals keep a solid canvas so the screen underneath doesn't show through. */}
          <Stack.Screen name="checklist" options={{ presentation: 'modal', contentStyle: { backgroundColor: colors.background } }} />
          <Stack.Screen name="confirmation" options={{ presentation: 'modal', gestureEnabled: false, contentStyle: { backgroundColor: colors.background } }} />
          <Stack.Screen name="settings" />
          <Stack.Screen name="about" />
          <Stack.Screen name="help" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Screen name="+not-found" />
      </Stack>
    </View>
  );
}

function StartupError({ message }: { message: string }) {
  return (
    <SafeAreaProvider>
      <Screen>
        <Text variant="title" style={{ marginTop: spacing.xxxl }}>
          {t('root.startError')}
        </Text>
        <Text variant="body" color="textMuted" style={{ marginTop: spacing.sm }}>
          {message}
        </Text>
      </Screen>
    </SafeAreaProvider>
  );
}

/** Root error boundary (rules/error-handling.md): a crash in a screen never leaves a blank app. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  logger.error('screen crashed', { error: error.message });
  return (
    <SafeAreaProvider>
      <Screen>
        <Text variant="title" style={{ marginTop: spacing.xxxl }}>
          {t('common.somethingWrong')}
        </Text>
        <Text variant="body" color="textMuted" style={{ marginVertical: spacing.md }}>
          {t('root.crashMessage')}
        </Text>
        <Button label={t('common.tryAgain')} onPress={() => void retry()} />
      </Screen>
    </SafeAreaProvider>
  );
}
