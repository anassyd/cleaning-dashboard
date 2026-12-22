import type { ChecklistItem } from '@cpm/shared';
import { CameraView } from 'expo-camera';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Banner, Button, CheckboxMark, EmptyState, Icon, IconTile, PriorityBadge, ScreenHeader, Text } from '@/components/ui';
import { roomExtras } from '@/features/rooms/rooms-view';
import type { QueueItem } from '@/features/sync/types';
import { useT } from '@/lib/i18n';
import { logger } from '@/lib/logger';
import { useServices } from '@/lib/services';
import { createStyles } from '@/theme/theme';
import { elevation, radius, sizes, spacing, TOUCH_TARGET } from '@/theme/tokens';
import { attachDraftPhoto, checklistFromTemplate, confirmScan, roomChecklist } from './capture';
import { lateNotice } from './lateness';
import { removePhoto, storePhoto } from './photo-storage';

/**
 * After the scan (MOBILE §2.6): an optional checklist and photo, then Confirm or Skip.
 * The scan itself is already saved. Leaving this screen any way never loses it.
 */
export function ChecklistScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { scanId } = useLocalSearchParams<{ scanId: string }>();
  const services = useServices();
  const { t, formatDate } = useT();
  const [item, setItem] = useState<QueueItem | null | undefined>(undefined);
  const [rows, setRows] = useState<ChecklistItem[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const finished = useRef(false);
  const cameraRef = useRef<CameraView>(null);
  // What the user has done so far, for the unmount cleanup below (it only sees the first render).
  const latest = useRef<{ rows: ChecklistItem[]; photo: string | null }>({ rows: [], photo: null });
  useEffect(() => {
    latest.current = { rows, photo };
  }, [rows, photo]);

  useEffect(() => {
    void services.queue.get(scanId).then((loaded) => {
      setItem(loaded);
      if (!loaded) return;
      // The rows come from the template version captured with the scan (D-37): the scanned room's
      // own template, else the global one (D-51).
      const checklist = roomChecklist(services.roomsCache.get(loaded.userId), loaded.roomIdHint);
      if (checklist && checklist.version === loaded.checklistVersion) setRows(checklistFromTemplate(checklist.template));
    });
  }, [scanId, services]);

  // Closing the sheet without Confirm or Skip keeps the scan and what was already done on it:
  // the photo, and the checklist if any row was ticked (D-39). Nothing the user made is lost.
  useEffect(
    () => () => {
      if (finished.current) return;
      const { rows: doneRows, photo: takenPhoto } = latest.current;
      confirmScan(services.queue, scanId, {
        checklist: doneRows.some((row) => row.checked) ? doneRows : null,
        photoPath: takenPhoto,
      })
        .then(async () => {
          await services.refreshQueue();
          void services.engine.run(); // never rejects (it reports failures itself)
        })
        .catch((failure: unknown) => {
          // The scan stays a draft and is recovered at the next start (D-39).
          logger.error('confirming a closed scan failed', { error: String(failure) });
        });
    },
    [scanId, services],
  );

  const finish = async (withExtras: boolean): Promise<void> => {
    setSaving(true);
    try {
      await confirmScan(services.queue, scanId, {
        checklist: withExtras && rows.length > 0 ? rows : null,
        photoPath: withExtras ? photo : null,
      });
      finished.current = true;
      // Only once "Skip" is saved: before that, the queue row may still point to the file.
      if (!withExtras && photo) await removePhoto(photo);
      await services.refreshQueue();
      void services.engine.run();
      router.replace({ pathname: '/confirmation', params: { scanId } });
    } catch (failure: unknown) {
      logger.error('confirming a scan failed', { error: String(failure) });
      setError(t('checklist.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const takePhoto = async (): Promise<void> => {
    if (!cameraRef.current) return;
    setCapturing(true);
    try {
      const picture = await cameraRef.current.takePictureAsync({ quality: 0.8, shutterSound: false });
      const stored = await storePhoto(picture.uri, { width: picture.width, height: picture.height }, scanId);
      // Recorded on the draft at once, so a crash on this screen can't separate the scan from its photo.
      await attachDraftPhoto(services.queue, scanId, stored);
      setPhoto(stored);
      setCamera(false);
    } catch (failure: unknown) {
      logger.error('taking a photo failed', { error: String(failure) });
      setError(t('checklist.photoFailed'));
    } finally {
      setCapturing(false);
    }
  };

  if (item === undefined) return <SafeAreaView style={styles.root} />;
  if (item === null) {
    return (
      <SafeAreaView style={styles.root}>
        <EmptyState icon="warning" title={t('common.scanNotFound')} message={t('common.scanNotFoundMessage')} actionLabel={t('checklist.backToRooms')} onAction={() => { router.dismissAll(); }} />
      </SafeAreaView>
    );
  }

  if (camera) {
    return (
      <View style={styles.cameraRoot}>
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" />
        <SafeAreaView style={styles.cameraControls} edges={['bottom']}>
          <Button label={t('checklist.takePhoto')} icon="camera" variant="accent" onPress={() => void takePhoto()} loading={capturing} testID="take-photo" />
          <Button label={t('common.cancel')} variant="secondary" onPress={() => { setCamera(false); }} />
        </SafeAreaView>
      </View>
    );
  }

  const allChecked = rows.length > 0 && rows.every((row) => row.checked);
  const cachedRoom = item.roomIdHint ? services.roomsCache.get(item.userId)?.items.find((entry) => entry.room.id === item.roomIdHint) : undefined;
  const extras = cachedRoom ? roomExtras(cachedRoom) : { priority: null, photoUrl: null };
  // D-19: warn before confirming that this scan won't complete the room (judged on the device, offline too).
  const late = lateNotice(item, services.roomsCache.get(item.userId));

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      {/* Back keeps the scan (the unmount effect above confirms it with what was done). */}
      <ScreenHeader title={t('checklist.title')} onBack={() => { router.back(); }} />
      <ScrollView contentContainerStyle={styles.content}>
        {late ? (
          <Banner
            tone="warning"
            title={t('checklist.lateTitle')}
            message={late.window ? t('checklist.lateMessage', { window: late.window }) : t('confirm.lateMessageNoWindow', { room: late.room, time: late.time })}
            testID="late-banner"
          />
        ) : null}
        <View style={styles.roomCard}>
          {extras.photoUrl ? (
            <Image source={{ uri: extras.photoUrl }} style={styles.roomPhoto} contentFit="cover" accessibilityLabel={t('common.roomPhoto')} />
          ) : (
            <IconTile icon="bed" size={sizes.iconTile} />
          )}
          <View style={styles.flex}>
            <Text variant="subheading">{item.roomNameHint ?? t('common.unverifiedRoom')}</Text>
            <View style={styles.scannedRow}>
              <Icon name="clock" size={14} color="textMuted" />
              <Text variant="caption" color="textMuted">
                {t('checklist.scannedAt', { time: formatDate(new Date(item.scannedAt), { hour: '2-digit', minute: '2-digit' }) })}
                {item.roomNameHint ? '' : t('checklist.confirmedOnSync')}
              </Text>
            </View>
            {extras.priority ? <PriorityBadge priority={extras.priority} /> : null}
          </View>
          <View style={styles.scannedBadge} accessibilityLabel={t('checklist.scanned')}>
            <Text variant="overline" color="done">
              {t('checklist.scanned')}
            </Text>
          </View>
        </View>

        {error ? <Banner tone="danger" message={error} /> : null}

        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text variant="heading" accessibilityRole="header">
              {t('checklist.tasks')}
            </Text>
            {rows.length > 0 ? (
              <Pressable
                onPress={() => {
                  setRows((current) => current.map((entry) => ({ ...entry, checked: !allChecked })));
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: allChecked }}
                accessibilityLabel={t('checklist.selectAllA11y')}
                style={styles.selectAll}
                testID="select-all"
              >
                <Text variant="label" color="text">
                  {t('checklist.selectAll')}
                </Text>
              </Pressable>
            ) : null}
          </View>
          {rows.length === 0 ? (
            <View style={styles.taskCard}>
              <Text variant="body" color="textMuted" style={styles.noTasks}>
                {t('checklist.noChecklist')}
              </Text>
            </View>
          ) : (
            <View style={styles.taskCard}>
              {rows.map((row, index) => (
                <Pressable
                  key={row.key}
                  onPress={() => {
                    setRows((current) => current.map((entry, at) => (at === index ? { ...entry, checked: !entry.checked } : entry)));
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: row.checked }}
                  accessibilityLabel={row.label}
                  style={[styles.row, index < rows.length - 1 && styles.rowDivider]}
                  testID={`check-${row.key}`}
                >
                  <CheckboxMark checked={row.checked} />
                  <Text variant="body" style={styles.flex}>
                    {row.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        <View style={styles.section}>
          <Text variant="heading" accessibilityRole="header">
            {t('checklist.addPhotoTitle')} <Text variant="body" color="textMuted">{t('checklist.optional')}</Text>
          </Text>
          <View style={styles.tiles}>
            {photo ? (
              <>
                <Image source={{ uri: photo }} style={styles.photoTile} contentFit="cover" accessibilityLabel={t('checklist.photoPreview')} />
                <View style={styles.photoActions}>
                  <Button label={t('checklist.retake')} icon="camera" variant="secondary" onPress={() => { setCamera(true); }} />
                  <Button
                    label={t('checklist.remove')}
                    variant="ghost"
                    onPress={() => {
                      attachDraftPhoto(services.queue, scanId, null)
                        .then(() => removePhoto(photo))
                        .then(() => {
                          setPhoto(null);
                        })
                        .catch((failure: unknown) => {
                          logger.error('removing a photo failed', { error: String(failure) });
                          setError(t('checklist.removeFailed'));
                        });
                    }}
                  />
                </View>
              </>
            ) : (
              <Pressable onPress={() => { setCamera(true); }} accessibilityRole="button" accessibilityLabel={t('checklist.addPhotoA11y')} style={styles.addPhoto} testID="add-photo">
                <Icon name="addPhoto" size={22} color="textMuted" />
                <Text variant="caption" color="textMuted">
                  {t('checklist.addPhoto')}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Button label={t('checklist.confirm')} onPress={() => void finish(true)} loading={saving} testID="confirm-scan" />
        <Button label={t('checklist.skip')} variant="ghost" onPress={() => void finish(false)} disabled={saving} testID="skip-scan" />
      </View>
    </SafeAreaView>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl, gap: spacing.xl },
  flex: { flex: 1, gap: spacing.xxs },
  roomCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, ...elevation.card, padding: spacing.md },
  roomPhoto: { width: sizes.thumbnail, height: sizes.thumbnail, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  scannedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  scannedBadge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm, backgroundColor: colors.doneSoft, alignSelf: 'flex-start' },
  section: { gap: spacing.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectAll: { minHeight: TOUCH_TARGET, justifyContent: 'center', paddingHorizontal: spacing.xs },
  taskCard: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, ...elevation.card, paddingHorizontal: spacing.md },
  noTasks: { paddingVertical: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TOUCH_TARGET + spacing.md },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  tiles: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  addPhoto: {
    width: sizes.photoTile,
    height: sizes.photoTile,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  photoTile: { width: sizes.photoTile, height: sizes.photoTile, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  photoActions: { flex: 1, gap: spacing.xs },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.xxs, backgroundColor: colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  cameraRoot: { flex: 1, backgroundColor: colors.camera },
  cameraControls: { position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.lg, gap: spacing.sm },
}),
);
