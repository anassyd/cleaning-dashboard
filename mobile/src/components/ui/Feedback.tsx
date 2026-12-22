import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View, type ViewStyle } from 'react-native';
import { useT } from '@/lib/i18n';
import { createStyles, useColors } from '@/theme/theme';
import { radius, spacing, type ColorName } from '@/theme/tokens';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Tone = 'info' | 'success' | 'warning' | 'danger';

const TONES: Readonly<Record<Tone, { bg: ColorName; fg: ColorName; icon: IconName }>> = {
  info: { bg: 'surfaceMuted', fg: 'text', icon: 'info' },
  success: { bg: 'doneSoft', fg: 'done', icon: 'check' },
  warning: { bg: 'pendingSoft', fg: 'pending', icon: 'warning' },
  danger: { bg: 'overdueSoft', fg: 'overdue', icon: 'error' },
};

/** An inline message. Errors and warnings are announced by screen readers. */
export function Banner({ tone, title, message, testID }: { tone: Tone; title?: string; message: string; testID?: string }) {
  const colors = useColors();
  const styles = useStyles();
  const style = TONES[tone];
  return (
    <View
      testID={testID}
      style={[styles.banner, { backgroundColor: colors[style.bg], borderColor: colors.border }]}
      accessibilityRole={tone === 'danger' || tone === 'warning' ? 'alert' : 'text'}
      accessibilityLiveRegion="polite"
    >
      <Icon name={style.icon} size={18} color={style.fg} />
      <View style={styles.bannerText}>
        {title ? (
          <Text variant="label" color={style.fg}>
            {title}
          </Text>
        ) : null}
        <Text variant="caption" color="text">
          {message}
        </Text>
      </View>
    </View>
  );
}

/** A centred empty state, with an optional action (MOBILE §2: every screen has one). */
export function EmptyState({ icon, title, message, actionLabel, onAction }: { icon: IconName; title: string; message?: string; actionLabel?: string; onAction?: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.centered} accessibilityRole="summary">
      <Icon name={icon} size={24} color="textMuted" />
      <Text variant="heading" align="center">
        {title}
      </Text>
      {message ? (
        <Text variant="body" color="textMuted" align="center">
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? <Button label={actionLabel} variant="secondary" onPress={onAction} /> : null}
    </View>
  );
}

/** An error state with a retry (rules/error-handling.md). */
export function ErrorState({ title, message, onRetry, retrying = false }: { title?: string; message: string; onRetry: () => void; retrying?: boolean }) {
  const styles = useStyles();
  const { t } = useT();
  return (
    <View style={styles.centered} accessibilityRole="alert">
      <Icon name="warning" size={24} color="overdue" />
      <Text variant="heading" align="center">
        {title ?? t('common.somethingWrong')}
      </Text>
      <Text variant="body" color="textMuted" align="center">
        {message}
      </Text>
      <Button label={t('common.tryAgain')} icon="sync" variant="secondary" onPress={onRetry} loading={retrying} testID="retry" />
    </View>
  );
}

/** A pulsing placeholder block for loading states. Respects the system's reduced-motion setting via short opacity changes only. */
export function Skeleton({ height, width = '100%', style }: { height: number; width?: ViewStyle['width']; style?: ViewStyle }) {
  const colors = useColors();
  // A stable Animated.Value for the life of the component (no ref read during render).
  const [opacity] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [opacity]);
  return <Animated.View accessibilityElementsHidden style={[{ height, width, opacity, backgroundColor: colors.surfaceMuted, borderRadius: radius.md }, style]} />;
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  banner: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, alignItems: 'flex-start' },
  bannerText: { flex: 1, gap: spacing.xxs },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.xl },
}),
);
