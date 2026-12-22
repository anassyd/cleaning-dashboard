import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { useColors } from '@/theme/theme';
import { typography, type ColorName, type TypographyVariant } from '@/theme/tokens';

export interface TextProps extends RNTextProps {
  variant?: TypographyVariant;
  color?: ColorName;
  align?: 'left' | 'center' | 'right';
}

/** Typography from tokens only. Scales with the system font size (Dynamic Type). */
export function Text({ variant = 'body', color = 'text', align, style, ...rest }: TextProps) {
  const colors = useColors();
  return <RNText {...rest} style={[typography[variant], { color: colors[color] }, align ? { textAlign: align } : null, style]} />;
}
