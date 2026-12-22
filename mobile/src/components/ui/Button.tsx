import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { createStyles, useColors } from '@/theme/theme';
import { CONTROL_HEIGHT, elevation, radius, spacing, type ColorName } from '@/theme/tokens';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: Variant;
  /** An icon before the label. */
  icon?: IconName;
  /** An icon after the label, as in "Sign In →" and "Confirm Completion ✓" (reference design). */
  trailingIcon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  accessibilityHint?: string;
}

const STYLE: Readonly<Record<Variant, { bg: ColorName | null; fg: ColorName; border: ColorName | null; shadow: boolean }>> = {
  primary: { bg: 'primary', fg: 'textInverse', border: null, shadow: false },
  accent: { bg: 'primary', fg: 'textInverse', border: null, shadow: false },
  secondary: { bg: 'surface', fg: 'text', border: 'border', shadow: false },
  ghost: { bg: null, fg: 'text', border: null, shadow: false },
  danger: { bg: 'surface', fg: 'overdue', border: 'border', shadow: false },
};

/** A full-width button, 44 tall, radius 8, flat (shadcn-style). */
export function Button({ label, onPress, variant = 'primary', icon, trailingIcon, loading = false, disabled = false, testID, accessibilityHint }: ButtonProps) {
  const colors = useColors();
  const styles = useStyles();
  const style = STYLE[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        style.bg ? { backgroundColor: colors[style.bg] } : null,
        style.border ? { borderWidth: 1, borderColor: colors[style.border] } : null,
        style.shadow && !inactive ? elevation.card : null,
        pressed && !inactive ? styles.pressed : null,
        inactive ? styles.inactive : null,
      ]}
    >
      <View style={styles.content}>
        {loading ? <ActivityIndicator color={colors[style.fg]} /> : icon ? <Icon name={icon} size={20} color={style.fg} /> : null}
        <Text variant="button" color={style.fg}>
          {label}
        </Text>
        {trailingIcon && !loading ? <Icon name={trailingIcon} size={20} color={style.fg} /> : null}
      </View>
    </Pressable>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  base: {
    minHeight: CONTROL_HEIGHT,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  pressed: { opacity: 0.8 },
  inactive: { opacity: 0.5 },
}),
);
