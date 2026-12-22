import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useT } from '@/lib/i18n';
import { createStyles, useColors } from '@/theme/theme';
import { CONTROL_HEIGHT, radius, spacing, TOUCH_TARGET, typography } from '@/theme/tokens';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string | undefined;
  hint?: string;
  secure?: boolean;
  /** A leading icon; with it the label becomes the placeholder (reference design, D-42). */
  icon?: IconName;
}

/** A labelled input with inline error, and a show/hide toggle for passwords. */
export function TextField({ label, error, hint, secure = false, icon, editable = true, ...rest }: TextFieldProps) {
  const colors = useColors();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(secure);
  const { t } = useT();
  return (
    <View style={styles.wrapper}>
      {icon ? null : (
        <Text variant="label" color="text">
          {label}
        </Text>
      )}
      <View style={[styles.field, focused && styles.focused, error ? styles.invalid : null, !editable && styles.disabled]}>
        {icon ? <Icon name={icon} size={20} color="textMuted" /> : null}
        <TextInput
          placeholder={icon ? label : undefined}
          {...rest}
          editable={editable}
          accessibilityLabel={label}
          accessibilityHint={hint}
          secureTextEntry={hidden}
          placeholderTextColor={colors.textMuted}
          onFocus={(event) => {
            setFocused(true);
            rest.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            rest.onBlur?.(event);
          }}
          style={styles.input}
        />
        {secure ? (
          <Pressable
            onPress={() => {
              setHidden((value) => !value);
            }}
            accessibilityRole="button"
            accessibilityLabel={hidden ? t('common.showPassword') : t('common.hidePassword')}
            hitSlop={8}
            style={styles.toggle}
          >
            <Icon name={hidden ? 'eye' : 'eyeOff'} size={20} color="textMuted" />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text variant="caption" color="overdue" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" color="textMuted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  wrapper: { gap: spacing.xs },
  field: {
    minHeight: CONTROL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  // Colour only, so the text doesn't shift when the field gains focus.
  focused: { borderColor: colors.focus, backgroundColor: colors.surface },
  invalid: { borderColor: colors.overdue },
  disabled: { backgroundColor: colors.surfaceMuted },
  input: { flex: 1, ...typography.body, color: colors.text, paddingVertical: spacing.sm },
  toggle: { minWidth: TOUCH_TARGET, minHeight: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
}),
);
