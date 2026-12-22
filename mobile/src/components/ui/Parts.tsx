import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '@/lib/i18n';
import { createStyles } from '@/theme/theme';
import { radius, sizes, spacing, TOUCH_TARGET, type ColorName } from '@/theme/tokens';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** A screen header: back arrow at the start, a start-aligned title, an optional item at the end. */
export function ScreenHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const styles = useStyles();
  const { t } = useT();
  return (
    <View style={styles.header}>
      <View style={styles.headerSide}>
        {onBack ? (
          <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={4} style={styles.headerButton} testID="header-back">
            <Icon name="back" size={24} color="text" />
          </Pressable>
        ) : null}
      </View>
      <Text variant="screenTitle" accessibilityRole="header" style={styles.headerTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={[styles.headerSide, styles.headerRight]}>{right}</View>
    </View>
  );
}

/**
 * A list-row icon. Plain and monochrome: no coloured tile behind it. `color` and `background`
 * are kept for call-site compatibility; only a status colour (done/pending/overdue) tints the glyph.
 */
export function IconTile({ icon, size = sizes.iconTile, color = 'textMuted' }: { icon: IconName; size?: number; color?: ColorName; background?: ColorName; round?: boolean }) {
  const tint: ColorName = color === 'done' || color === 'pending' || color === 'overdue' ? color : 'textMuted';
  const glyph = Math.round(size * 0.5);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: glyph, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={glyph} color={tint} />
    </View>
  );
}

/** A plain square checkbox (visual only; the row around it carries the role and state). */
export function CheckboxMark({ checked }: { checked: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.checkbox, checked ? styles.checkboxOn : null]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {checked ? <Icon name="checkmark" size={14} color="textInverse" /> : null}
    </View>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: TOUCH_TARGET + spacing.md, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  headerSide: { minWidth: spacing.sm, alignItems: 'flex-start' },
  headerRight: { alignItems: 'flex-end' },
  headerTitle: { flex: 1, textAlign: 'auto' },
  headerButton: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  checkbox: { width: sizes.checkbox, height: sizes.checkbox, borderRadius: radius.sm - 2, borderWidth: 1, borderColor: colors.textMuted, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
}),
);
