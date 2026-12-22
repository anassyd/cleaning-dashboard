import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Banner, Button, IconTile, ScreenHeader, Text, type IconName } from '@/components/ui';
import { removePhoto } from '@/features/scan/photo-storage';
import { readEnv } from '@/lib/env';
import { needsRestart, useLanguageStore, useT, type Language, type TranslationKey } from '@/lib/i18n';
import { logger } from '@/lib/logger';
import { useServices } from '@/lib/services';
import { useQueueStore, useSessionStore } from '@/lib/stores';
import { createStyles, useThemeStore, type ThemeMode } from '@/theme/theme';
import { elevation, radius, spacing, TOUCH_TARGET } from '@/theme/tokens';
import { clearableSynced, clearSyncedHistory } from './clear-synced';

const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';

function Page({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  const router = useRouter();
  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <ScreenHeader title={title} onBack={() => { router.back(); }} />
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
    </SafeAreaView>
  );
}

function InfoRow({ icon, label, value, last = false }: { icon: IconName; label: string; value: string; last?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.row, !last && styles.rowDivider]} accessible accessibilityLabel={`${label}: ${value}`}>
      <IconTile icon={icon} />
      <View style={styles.flex}>
        <Text variant="label">{label}</Text>
        <Text variant="caption" color="textMuted" selectable>
          {value}
        </Text>
      </View>
    </View>
  );
}

const THEME_OPTIONS: readonly { mode: ThemeMode; label: TranslationKey }[] = [
  { mode: 'system', label: 'settings.themeSystem' },
  { mode: 'light', label: 'settings.themeLight' },
  { mode: 'dark', label: 'settings.themeDark' },
];

/** System / Light / Dark segmented control (P5 bonus theme, D-23). The choice is saved on the device. */
function ThemeSelector() {
  const styles = useStyles();
  const { t } = useT();
  const mode = useThemeStore((state) => state.mode);
  const setMode = useThemeStore((state) => state.setMode);
  return (
    <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={t('settings.appearance')}>
      {THEME_OPTIONS.map((option) => {
        const selected = option.mode === mode;
        return (
          <Pressable
            key={option.mode}
            testID={`theme-${option.mode}`}
            onPress={() => {
              setMode(option.mode);
            }}
            accessibilityRole="radio"
            accessibilityLabel={t('settings.themeA11y', { mode: t(option.label) })}
            accessibilityState={{ selected, checked: selected }}
            style={[styles.segment, selected ? styles.segmentSelected : null]}
          >
            <Text variant="label" color={selected ? 'text' : 'textMuted'}>
              {t(option.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Language names are shown in their own language, whatever the active one. */
const LANGUAGE_OPTIONS: readonly { language: Language; label: string }[] = [
  { language: 'en', label: 'English' },
  { language: 'ar', label: 'العربية' },
];

/** English / العربية segmented control. Saved on the device; the layout direction follows it. */
function LanguageSelector() {
  const styles = useStyles();
  const { t } = useT();
  const language = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);
  return (
    <>
      <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={t('settings.language')}>
        {LANGUAGE_OPTIONS.map((option) => {
          const selected = option.language === language;
          return (
            <Pressable
              key={option.language}
              testID={`language-${option.language}`}
              onPress={() => {
                if (!selected) void setLanguage(option.language);
              }}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ selected, checked: selected }}
              style={[styles.segment, selected ? styles.segmentSelected : null]}
            >
              <Text variant="label" color={selected ? 'text' : 'textMuted'}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {needsRestart(language) ? <Banner tone="info" message={t('settings.restartToApply')} testID="language-restart" /> : null}
    </>
  );
}

/** App Settings: real settings only (no toggles the app doesn't honour). */
export function SettingsScreen() {
  const styles = useStyles();
  const { t, tn } = useT();
  const services = useServices();
  const userId = useSessionStore((state) => state.user?.id ?? null);
  const items = useQueueStore((state) => state.items);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; message: string } | null>(null);
  const clearable = clearableSynced(items);
  const apiUrl = readEnv().apiUrl;

  const clear = (): void => {
    if (!userId) return;
    Alert.alert(t('settings.clearTitle'), t('settings.clearMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.clear'),
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          clearSyncedHistory(services.queue, userId, removePhoto, Date.now())
            .then(async (count) => {
              await services.refreshQueue();
              setResult({ tone: 'success', message: tn('settings.clearDone', count) });
            })
            .catch((error: unknown) => {
              logger.error('clearing synced history failed', { error: String(error) });
              setResult({ tone: 'danger', message: t('settings.clearFailed') });
            })
            .finally(() => {
              setBusy(false);
            });
        },
      },
    ]);
  };

  return (
    <Page title={t('profile.settings')}>
      <Text variant="heading" accessibilityRole="header">
        {t('settings.appearance')}
      </Text>
      <ThemeSelector />
      <Text variant="heading" accessibilityRole="header">
        {t('settings.language')}
      </Text>
      <LanguageSelector />
      <View style={styles.card}>
        <InfoRow icon="server" label={t('settings.server')} value={apiUrl} />
        <InfoRow icon="info" label={t('settings.version')} value={APP_VERSION} last />
      </View>
      <Text variant="heading" accessibilityRole="header">
        {t('settings.storage')}
      </Text>
      <View style={styles.card}>
        <InfoRow icon="queue" label={t('settings.syncedKept')} value={t('settings.syncedKeptValue', { count: clearable })} last />
      </View>
      {result ? <Banner tone={result.tone} message={result.message} testID="clear-result" /> : null}
      <Button label={t('settings.clearButton')} icon="trash" variant="danger" onPress={clear} loading={busy} disabled={clearable === 0} testID="clear-synced" />
    </Page>
  );
}

export function AboutScreen() {
  const styles = useStyles();
  const { t } = useT();
  return (
    <Page title={t('profile.about')}>
      <View style={styles.aboutHead}>
        <Text variant="title" accessibilityRole="header">
          {t('common.appName')}
        </Text>
        <Text variant="body" color="textMuted">
          {t('about.version', { version: APP_VERSION })}
        </Text>
      </View>
      <View style={styles.card}>
        <Text variant="body" style={styles.paragraph}>
          {t('about.body')}
        </Text>
      </View>
    </Page>
  );
}

const FAQ: readonly { q: TranslationKey; a: TranslationKey }[] = [
  { q: 'help.q1', a: 'help.a1' },
  { q: 'help.q2', a: 'help.a2' },
  { q: 'help.q3', a: 'help.a3' },
  { q: 'help.q4', a: 'help.a4' },
];

export function HelpScreen() {
  const styles = useStyles();
  const { t } = useT();
  return (
    <Page title={t('profile.help')}>
      {FAQ.map((entry) => (
        <View key={entry.q} style={styles.card}>
          <View style={styles.faq}>
            <Text variant="subheading" accessibilityRole="header">
              {t(entry.q)}
            </Text>
            <Text variant="body" color="textMuted">
              {t(entry.a)}
            </Text>
          </View>
        </View>
      ))}
    </Page>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl, gap: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, ...elevation.card, paddingHorizontal: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  flex: { flex: 1, gap: spacing.xxs },
  aboutHead: { gap: spacing.xxs, marginVertical: spacing.md },
  paragraph: { paddingVertical: spacing.md },
  faq: { gap: spacing.sm, paddingVertical: spacing.md },
  segments: { flexDirection: 'row', gap: spacing.xs, padding: spacing.xs, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  segment: { flex: 1, minHeight: TOUCH_TARGET, borderRadius: radius.sm, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  segmentSelected: { backgroundColor: colors.background, borderColor: colors.border },
}),
);
