import { Tabs } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { unsentCount, useQueueStore } from '@/lib/stores';
import { createStyles, useColors } from '@/theme/theme';
import { elevation, sizes, spacing, typography } from '@/theme/tokens';

const BAR_HEIGHT = 64;

/**
 * Bottom tabs as in the owner's reference image (D-42, D-44): Home · History · raised Scan · Profile · Sync.
 * The spec's Rooms tab is "Home"; Sync shows the device queue.
 */
export default function AppTabs() {
  const colors = useColors();
  const styles = useStyles();
  const pending = useQueueStore((state) => unsentCount(state.items));
  const insets = useSafeAreaInsets();
  const { t } = useT();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: 'transparent' },
        tabBarInactiveTintColor: colors.textMuted,
        tabBarActiveTintColor: colors.accent,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopWidth: 0,
          borderTopColor: colors.border,
          // Floating white bar with the dashboard's soft card shadow.
          shadowColor: colors.shadow,
          ...elevation.card,
          shadowOffset: { width: 0, height: -4 },
          height: BAR_HEIGHT + insets.bottom,
          paddingTop: spacing.sm,
          paddingBottom: insets.bottom + spacing.xs,
        },
        tabBarLabelStyle: { ...typography.overline, letterSpacing: 0 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.home'), tabBarAccessibilityLabel: t('tabs.homeA11y'), tabBarIcon: ({ focused }) => <Icon name="home" size={22} color={focused ? 'accent' : 'textMuted'} /> }}
      />
      <Tabs.Screen
        name="history"
        options={{ title: t('tabs.history'), tabBarIcon: ({ focused }) => <Icon name="history" size={22} color={focused ? 'accent' : 'textMuted'} /> }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: t('tabs.scan'),
          tabBarAccessibilityLabel: t('tabs.scanA11y'),
          // A custom button so the raised circle sits exactly in the middle of its slot,
          // whatever size the tab bar gives the default icon wrapper.
          tabBarButton: (props) => {
            const focused = props.accessibilityState?.selected === true || props['aria-selected'] === true;
            return (
              <Pressable
                onPress={props.onPress}
                onLongPress={props.onLongPress}
                accessibilityRole="button"
                accessibilityLabel={t('tabs.scanA11y')}
                accessibilityState={{ selected: focused }}
                testID={props.testID}
                style={styles.scanSlot}
              >
                <View style={[styles.scanButton, focused && styles.scanButtonFocused]}>
                  <Icon name="scan" size={24} color="textInverse" />
                </View>
                <Text variant="overline" color={focused ? 'accent' : 'textMuted'} style={styles.scanLabel}>
                  {t('tabs.scan')}
                </Text>
              </Pressable>
            );
          },
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: t('tabs.profile'), tabBarIcon: ({ focused }) => <Icon name="profile" size={22} color={focused ? 'accent' : 'textMuted'} /> }}
      />
      <Tabs.Screen
        name="sync"
        options={{
          title: t('tabs.sync'),
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.primary, color: colors.textInverse, fontVariant: ['tabular-nums'] },
          tabBarAccessibilityLabel: pending > 0 ? t('tabs.syncWaitingA11y', { count: pending }) : t('tabs.sync'),
          tabBarIcon: ({ focused }) => <Icon name="sync" size={22} color={focused ? 'accent' : 'textMuted'} />,
        }}
      />
    </Tabs>
  );
}


const useStyles = createStyles((colors) =>
  StyleSheet.create({
  scanSlot: { flex: 1, alignItems: 'center', justifyContent: 'flex-start' },
  scanButton: {
    width: sizes.scanButton,
    height: sizes.scanButton,
    borderRadius: sizes.scanButton / 2,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -spacing.lg,
    borderWidth: spacing.xs,
    borderColor: colors.surface,
    shadowColor: colors.primary,
    ...elevation.raised,
  },
  scanButtonFocused: { backgroundColor: colors.primaryPressed },
  scanLabel: { letterSpacing: 0, marginTop: 2 },
}),
);
