import { Pressable, StyleSheet, View } from 'react-native';
import type { OccurrenceStatus } from '@cpm/shared';
import { formatNumber, useT, type TranslationKey } from '@/lib/i18n';
import { createStyles, useColors } from '@/theme/theme';
import { radius, spacing, TOUCH_TARGET, type ColorName } from '@/theme/tokens';
import { type IconName } from './Icon';
import { Text } from './Text';

export type DisplayStatus = OccurrenceStatus | 'pending';

const STATUS: Readonly<Record<DisplayStatus, { label: TranslationKey; fg: ColorName; bg: ColorName; dot: ColorName; icon: IconName }>> = {
  due: { label: 'status.due', fg: 'pending', bg: 'pendingSoft', dot: 'pendingDot', icon: 'clock' },
  done: { label: 'status.done', fg: 'done', bg: 'doneSoft', dot: 'doneDot', icon: 'check' },
  overdue: { label: 'status.overdue', fg: 'overdue', bg: 'overdueSoft', dot: 'overdueDot', icon: 'warning' },
  missed: { label: 'status.missed', fg: 'missed', bg: 'missedSoft', dot: 'missedDot', icon: 'error' },
  pending: { label: 'status.pending', fg: 'pending', bg: 'pendingSoft', dot: 'pendingDot', icon: 'sync' },
};

export function statusColor(status: DisplayStatus): ColorName {
  return STATUS[status].fg;
}

/** Status as a small tinted badge: colour + word (never colour alone, MOBILE §6). */
export function StatusBadge({ status }: { status: DisplayStatus }) {
  const colors = useColors();
  const styles = useStyles();
  const style = STATUS[status];
  const { t } = useT();
  return (
    <View style={[styles.badge, { backgroundColor: colors[style.bg] }]} accessibilityLabel={t('common.statusA11y', { status: t(style.label) })}>
      <View style={[styles.dot, { backgroundColor: colors[style.dot] }]} />
      <Text variant="overline" color={style.fg} style={styles.badgeText}>
        {t(style.label)}
      </Text>
    </View>
  );
}


export type Priority = 'high' | 'medium' | 'low';

const PRIORITY: Readonly<Record<Priority, { label: TranslationKey; fg: ColorName; bg: ColorName; dot: ColorName }>> = {
  high: { label: 'priority.high', fg: 'overdue', bg: 'overdueSoft', dot: 'overdueDot' },
  medium: { label: 'priority.medium', fg: 'pending', bg: 'pendingSoft', dot: 'pendingDot' },
  low: { label: 'priority.low', fg: 'done', bg: 'doneSoft', dot: 'doneDot' },
};

/** The room's cleaning priority: colour + word (never colour alone). */
export function PriorityBadge({ priority }: { priority: Priority }) {
  const colors = useColors();
  const styles = useStyles();
  const style = PRIORITY[priority];
  const { t } = useT();
  return (
    <View style={[styles.badge, { backgroundColor: colors[style.bg] }]} accessibilityLabel={t('common.priorityA11y', { priority: t(style.label) })}>
      <View style={[styles.dot, { backgroundColor: colors[style.dot] }]} />
      <Text variant="overline" color={style.fg} style={styles.badgeText}>
        {t(style.label)}
      </Text>
    </View>
  );
}

/** A selectable filter chip with an optional count. */
export function Chip({ label, selected, onPress, count, testID }: { label: string; selected: boolean; onPress: () => void; count?: number; testID?: string }) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={count === undefined ? label : `${label}, ${count}`}
      hitSlop={{ top: spacing.xs, bottom: spacing.xs }}
      style={[styles.chip, selected ? styles.chipSelected : null]}
    >
      <Text variant="label" color={selected ? 'textInverse' : 'text'}>
        {label}
      </Text>
      {count === undefined ? null : (
        <View style={[styles.count, selected ? styles.countSelected : null]}>
          <Text variant="overline" color={selected ? 'accent' : 'textMuted'}>
            {formatNumber(count)}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  // Dashboard-style status pill: soft tint, a leading dot, bold word.
  badge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + spacing.xxs, paddingHorizontal: spacing.sm + spacing.xxs, paddingVertical: spacing.xxs + 1, borderRadius: radius.pill, alignSelf: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontWeight: '700' },
  chip: {
    minHeight: TOUCH_TARGET - spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  count: { minWidth: 20, paddingHorizontal: 6, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, alignItems: 'center' },
  countSelected: { backgroundColor: colors.surface },
}),
);
