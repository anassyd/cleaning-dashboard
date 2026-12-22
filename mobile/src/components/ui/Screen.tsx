import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { createStyles } from '@/theme/theme';
import { elevation, radius, spacing } from '@/theme/tokens';

/** Screen container: safe areas, background, optional scrolling and keyboard avoidance. */
export function Screen({ children, scroll = false, edges = ['top'], padded = true }: { children: ReactNode; scroll?: boolean; edges?: Edge[]; padded?: boolean }) {
  const styles = useStyles();
  const body = scroll ? (
    <ScrollView contentContainerStyle={[padded && styles.padded, styles.grow]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, padded && styles.padded]}>{children}</View>
  );
  return (
    <SafeAreaView style={styles.root} edges={edges}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ children, padded = true }: { children: ReactNode; padded?: boolean }) {
  const styles = useStyles();
  return <View style={[styles.card, padded && styles.cardPadding]}>{children}</View>;
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  padded: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  // Flat card: 1px border, radius 8, no shadow.
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, ...elevation.card },
  cardPadding: { padding: spacing.lg },
}),
);
