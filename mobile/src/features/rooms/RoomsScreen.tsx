import { Image } from 'expo-image';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Banner, Button, Chip, EmptyState, ErrorState, Icon, PriorityBadge, Skeleton, StatusBadge, Text } from '@/components/ui';
import { errorMessage } from '@/lib/error-messages';
import { t as translate, useT, type TranslationKey } from '@/lib/i18n';
import { useServices } from '@/lib/services';
import { unsentCount, useNetworkStore, useQueueStore, useSessionStore } from '@/lib/stores';
import { createStyles, useColors } from '@/theme/theme';
import { CONTROL_HEIGHT, elevation, radius, sizes, spacing, TOUCH_TARGET, typography, type ColorName } from '@/theme/tokens';
import { clockParts, filterRooms, floorsOf, formatClock, roomExtras, sortRooms, statusCounts, withQueue, type RoomRow, type StatusFilter } from './rooms-view';
import { useMyRooms } from './useMyRooms';

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs]);
  return debounced;
}

const STATUS_TABS: { key: StatusFilter; label: TranslationKey }[] = [
  { key: 'all', label: 'rooms.filterAll' },
  { key: 'due', label: 'status.due' },
  { key: 'done', label: 'status.done' },
  { key: 'overdue', label: 'status.overdue' },
];

/** "8:00 – 9:00 AM", or "11:30 AM – 12:30 PM" when the window crosses noon. */
function windowText(start: string, end: string): string {
  const from = clockParts(start);
  const to = clockParts(end);
  if (!from || !to) return `${formatClock(start)} – ${formatClock(end)}`;
  return from.suffix === to.suffix ? `${from.time} – ${to.time} ${to.suffix}` : `${from.time} ${from.suffix} – ${to.time} ${to.suffix}`;
}

export function RoomsScreen() {
  const colors = useColors();
  const styles = useStyles();
  const router = useRouter();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { engine } = useServices();
  const user = useSessionStore((state) => state.user);
  const queueItems = useQueueStore((state) => state.items);
  const online = useNetworkStore((state) => state.online);
  const rooms = useMyRooms();
  const { t, tn, formatDate, formatNumber } = useT();

  const [search, setSearch] = useState('');
  const [floor, setFloor] = useState<number | null>(null);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [selected, setSelected] = useState<RoomRow | null>(null);
  const debouncedSearch = useDebounced(search, 200);

  const rows = useMemo(() => sortRooms(withQueue(rooms.data?.items ?? [], queueItems, rooms.data ?? null)), [rooms.data, queueItems]);
  const visible = useMemo(() => filterRooms(rows, { search: debouncedSearch, floor, status }), [rows, debouncedSearch, floor, status]);
  const counts = useMemo(() => statusCounts(rows, { search: debouncedSearch, floor }), [rows, debouncedSearch, floor]);
  const totals = useMemo(() => statusCounts(rows, { search: '', floor: null }), [rows]);
  const floors = useMemo(() => floorsOf(rows), [rows]);
  const pending = unsentCount(queueItems);
  const filtersActive = debouncedSearch.trim() !== '' || floor !== null || status !== 'all';

  const refresh = (): void => {
    void rooms.refetch();
    void engine.run();
  };

  const clearFilters = (): void => {
    setSearch('');
    setFloor(null);
    setStatus('all');
  };

  const firstName = user ? (user.name.split(' ')[0] ?? user.name) : null;

  const dateLine = formatDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' });

  const header = (
    <View style={styles.header}>
      {/* Plain, start-aligned title block: large title, muted date line (no coloured header). */}
      <View style={[styles.hero, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.titleRow}>
          <View style={styles.flex}>
            <Text variant="display" accessibilityRole="header">
              {t('rooms.title')}
            </Text>
            <Text variant="body" color="textMuted" style={styles.heroSub}>
              {firstName ? t('rooms.subtitle', { date: dateLine, name: firstName }) : dateLine}
            </Text>
          </View>
          {pending > 0 ? (
            <View style={styles.pendingChip} accessibilityLabel={t('rooms.pendingA11y', { count: pending })}>
              <Icon name="sync" size={14} color="pending" />
              <Text variant="label" color="pending" style={styles.tabular}>
                {formatNumber(pending)}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Compact stat row: totals for today, whatever the filters. */}
      <View style={styles.summary} accessibilityRole="summary">
        <SummaryStat value={totals.all} label={t('rooms.statRooms')} tone="sky" />
        <SummaryStat value={totals.done} label={t('rooms.statDone')} tone="mint" />
        <SummaryStat value={totals.due + totals.overdue} label={t('rooms.statPending')} tone="peach" />
      </View>

      <View style={styles.body}>
        {!online ? <Banner tone="warning" title={t('common.offlineTitle')} message={t('rooms.offlineMessage')} /> : null}
        {rooms.fromCache && rooms.error ? <Banner tone="info" message={t('rooms.lastLoaded')} /> : null}

        <View style={styles.sectionRow}>
          <Text variant="label" color="textMuted" accessibilityRole="header">
            {t('rooms.today')}
          </Text>
          {filtersActive ? (
            <Pressable onPress={clearFilters} accessibilityRole="button" accessibilityLabel={t('rooms.seeAllA11y')} style={styles.seeAll} testID="see-all">
              <Text variant="label" color="text">
                {t('rooms.seeAll')}
              </Text>
            </Pressable>
          ) : (
            <Text variant="label" color="textMuted">
              {tn('rooms.count', totals.all)}
            </Text>
          )}
        </View>

        <View style={styles.search}>
          <Icon name="search" size={20} color="textMuted" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t('rooms.search')}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t('rooms.search')}
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
            testID="rooms-search"
          />
        </View>

        {floors.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityRole="tablist">
            <Chip label={t('rooms.allFloors')} selected={floor === null} onPress={() => { setFloor(null); }} />
            {floors.map((value) => (
              <Chip key={value} label={t('common.floor', { floor: value })} selected={floor === value} onPress={() => { setFloor(value); }} />
            ))}
          </ScrollView>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityRole="tablist">
          {STATUS_TABS.map((tab) => (
            <Chip key={tab.key} label={t(tab.label)} count={counts[tab.key]} selected={status === tab.key} onPress={() => { setStatus(tab.key); }} testID={`status-${tab.key}`} />
          ))}
          {counts.missed > 0 ? <Chip label={t('status.missed')} count={counts.missed} selected={status === 'missed'} onPress={() => { setStatus('missed'); }} /> : null}
        </ScrollView>
      </View>
    </View>
  );

  let body;
  if (rooms.isLoading) {
    body = (
      <View>
        {header}
        <View style={styles.list}>
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} height={64} style={{ marginBottom: spacing.sm, borderRadius: radius.lg }} />
          ))}
        </View>
      </View>
    );
  } else if (rooms.error && !rooms.data) {
    body = (
      <View style={styles.flex}>
        {header}
        <ErrorState title={t('rooms.loadError')} message={errorMessage(rooms.error)} onRetry={refresh} retrying={rooms.isRefetching} />
      </View>
    );
  } else {
    body = (
      <FlatList
        data={visible}
        keyExtractor={(row) => row.scheduleId}
        ListHeaderComponent={header}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={rooms.isRefetching} onRefresh={refresh} tintColor={colors.accent} progressViewOffset={insets.top} />}
        renderItem={({ item }) => (
          <View style={styles.listItem}>
            <RoomCard row={item} onPress={() => { setSelected(item); }} />
          </View>
        )}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        ListEmptyComponent={
          rows.length === 0 ? (
            <EmptyState icon="rooms" title={t('rooms.empty')} message={t('rooms.emptyMessage')} />
          ) : (
            <EmptyState icon="search" title={t('rooms.noMatch')} actionLabel={t('rooms.clearFilters')} onAction={clearFilters} />
          )
        }
        testID={filtersActive ? 'rooms-list-filtered' : 'rooms-list'}
      />
    );
  }

  return (
    <View style={styles.root}>
      {focused ? <StatusBar style="auto" /> : null}
      {body}
      <RoomSheet
        row={selected}
        onClose={() => { setSelected(null); }}
        onScan={() => {
          setSelected(null);
          router.navigate('/scan');
        }}
      />
    </View>
  );
}

type TileTone = 'mint' | 'peach' | 'lavender' | 'sky';

/** Pastel KPI tile fills and inks, as on the dashboard. */
const TILE: Readonly<Record<TileTone, { bg: ColorName; ink: ColorName }>> = {
  mint: { bg: 'tileMint', ink: 'tileMintInk' },
  peach: { bg: 'tilePeach', ink: 'tilePeachInk' },
  lavender: { bg: 'tileLavender', ink: 'tileLavenderInk' },
  sky: { bg: 'tileSky', ink: 'tileSkyInk' },
};

function SummaryStat({ value, label, tone }: { value: number; label: string; tone: TileTone }) {
  const { formatNumber } = useT();
  const styles = useStyles();
  const colors = useColors();
  const tile = TILE[tone];
  return (
    <View style={[styles.stat, { backgroundColor: colors[tile.bg] }]} accessible accessibilityLabel={`${formatNumber(value)} ${label}`}>
      <Text variant="caption" color={tile.ink} style={styles.statLabel}>
        {label}
      </Text>
      <Text variant="stat" color={tile.ink}>{formatNumber(value)}</Text>
    </View>
  );
}

/** The room "thumbnail": the room photo when the API sends one, else a small muted square with the room number. */
function RoomThumb({ photoUrl, label, size = sizes.iconTile }: { photoUrl: string | null; label: string; size?: number }) {
  const colors = useColors();
  if (photoUrl) {
    return <Image source={{ uri: photoUrl }} style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" accessibilityLabel={translate('common.roomPhoto')} />;
  }
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
      <Text variant="overline" color="textMuted" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
        {label}
      </Text>
    </View>
  );
}

/** "Room 102" → "102"; otherwise the first three characters of the name. */
function roomNumber(name: string): string {
  const digits = /\d+[A-Za-z]?/.exec(name);
  return digits ? digits[0].slice(0, 4) : name.trim().slice(0, 3).toUpperCase();
}

function RoomCard({ row, onPress }: { row: RoomRow; onPress: () => void }) {
  const { t } = useT();
  const styles = useStyles();
  const display = row.pendingSync ? 'pending' : row.status;
  const { priority, photoUrl } = roomExtras(row);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${t('rooms.cardA11y', { name: row.room.name, floor: row.room.floor, from: formatClock(row.windowStart), to: formatClock(row.windowEnd) })}${priority ? t('rooms.priorityPart', { priority: t(`priority.${priority}`) }) : ''}`}
      accessibilityHint={t('rooms.cardHint')}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <RoomThumb photoUrl={photoUrl} label={roomNumber(row.room.name)} />
      <View style={styles.cardBody}>
        <Text variant="subheading" numberOfLines={2}>
          {row.room.name}
        </Text>
        <View style={styles.metaRow}>
          <Text variant="caption" color="textMuted">
            {t('common.floor', { floor: row.room.floor })}
          </Text>
          {priority ? <PriorityBadge priority={priority} /> : null}
        </View>
        <View style={styles.metaRow}>
          <Icon name="clock" size={14} color="textMuted" />
          <Text variant="caption" color="textMuted">
            {t('rooms.due', { window: windowText(row.windowStart, row.windowEnd) })}
          </Text>
        </View>
      </View>
      <View style={styles.cardEnd}>
        <StatusBadge status={display} />
        <Icon name="chevron" size={20} color="textMuted" />
      </View>
    </Pressable>
  );
}

function RoomSheet({ row, onClose, onScan }: { row: RoomRow | null; onClose: () => void; onScan: () => void }) {
  const { t, formatDate } = useT();
  const styles = useStyles();
  const extras = row ? roomExtras(row) : null;
  return (
    <Modal visible={row !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={t('common.close')} accessibilityRole="button" />
      {row && extras ? (
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.handle} />
          <View style={styles.sheetHead}>
            <RoomThumb photoUrl={extras.photoUrl} label={roomNumber(row.room.name)} size={sizes.thumbnail} />
            <View style={styles.flex}>
              <Text variant="title" accessibilityRole="header">{row.room.name}</Text>
              <Text variant="body" color="textMuted">
                {t('common.floor', { floor: row.room.floor })} · {t('rooms.due', { window: windowText(row.windowStart, row.windowEnd) })}
              </Text>
            </View>
          </View>
          <View style={styles.metaRow}>
            <StatusBadge status={row.pendingSync ? 'pending' : row.status} />
            {extras.priority ? <PriorityBadge priority={extras.priority} /> : null}
          </View>
          <Text variant="body">
            {row.completedScan
              ? t('rooms.cleanedAt', { time: formatDate(new Date(row.completedScan.scannedAt), { hour: '2-digit', minute: '2-digit' }) })
              : row.pendingSync
                ? t('rooms.pendingSaved')
                : t('rooms.scanHint')}
          </Text>
          <Button label={t('rooms.scanQr')} icon="scan" variant="primary" onPress={onScan} />
          <Button label={t('common.close')} variant="ghost" onPress={onClose} />
        </View>
      ) : null}
    </Modal>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  header: { paddingBottom: spacing.sm },
  hero: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  heroSub: { marginTop: spacing.xxs },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  tabular: { fontVariant: ['tabular-nums'] },
  pendingChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.pendingSoft, borderRadius: radius.sm, paddingHorizontal: spacing.sm, minHeight: 28, marginTop: spacing.sm },
  summary: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg },
  stat: { flex: 1, gap: spacing.xs, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.lg },
  statLabel: { fontWeight: '600' },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, gap: spacing.md },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  seeAll: { minHeight: TOUCH_TARGET, justifyContent: 'center', paddingHorizontal: spacing.xs },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    minHeight: CONTROL_HEIGHT,
  },
  searchInput: { flex: 1, ...typography.body, color: colors.text },
  chips: { gap: spacing.sm, paddingEnd: spacing.lg, paddingVertical: spacing.xs },
  list: { paddingHorizontal: spacing.lg },
  listContent: { paddingBottom: spacing.xxxl, flexGrow: 1 },
  listItem: { paddingHorizontal: spacing.lg },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, ...elevation.card, paddingHorizontal: spacing.md, paddingVertical: spacing.md, minHeight: TOUCH_TARGET + spacing.lg },
  pressed: { backgroundColor: colors.surfaceMuted },
  cardBody: { flex: 1, gap: spacing.xxs },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  cardEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  scrim: { flex: 1, backgroundColor: colors.overlay },
  sheet: { backgroundColor: colors.surface, padding: spacing.xl, gap: spacing.md, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderTopWidth: 1, borderColor: colors.border },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border },
}),
);
