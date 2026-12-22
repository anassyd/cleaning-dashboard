import { LinearGradient } from 'expo-linear-gradient';
import { I18nManager, StyleSheet } from 'react-native';
import { useColors } from '@/theme/theme';

/**
 * The app-wide soft gradient behind every screen (dashboard `.app-backdrop`): lavender in the
 * top end corner fading through the canvas to mint at the bottom start. Mirrored in RTL.
 */
export function Backdrop() {
  const colors = useColors();
  const isRtl = I18nManager.isRTL;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[colors.backdropFrom, colors.background, colors.backdropTo]}
      locations={[0, 0.5, 1]}
      start={{ x: isRtl ? 0 : 1, y: 0 }}
      end={{ x: isRtl ? 1 : 0, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
}
