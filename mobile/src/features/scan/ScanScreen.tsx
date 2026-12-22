import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { AccessibilityInfo, Linking, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, EmptyState, Icon, Screen, Text } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { logger } from '@/lib/logger';
import { useServices } from '@/lib/services';
import { useNetworkStore, useSessionStore } from '@/lib/stores';
import { createStyles } from '@/theme/theme';
import { radius, sizes, spacing, TOUCH_TARGET } from '@/theme/tokens';
import { captureScan } from './capture';
import { ScanDebouncer, parseQrPayload } from './qr';

/**
 * The only way to record a cleaning: scanning the room's QR code with expo-camera (spec).
 * There is no manual check-off anywhere in the app.
 */
export function ScanScreen() {
  const styles = useStyles();
  const router = useRouter();
  const focused = useIsFocused();
  const services = useServices();
  const userId = useSessionStore((state) => state.user?.id ?? null);
  const online = useNetworkStore((state) => state.online);
  const [permission, requestPermission] = useCameraPermissions();
  const { t } = useT();
  const [torch, setTorch] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const busy = useRef(false);
  const debouncer = useRef(new ScanDebouncer()).current;
  const toggleTorch = (): void => {
    setTorch((value) => !value);
  };

  const showMessage = (text: string): void => {
    setMessage(text);
    AccessibilityInfo.announceForAccessibility(text);
    setTimeout(() => {
      setMessage((current) => (current === text ? null : current));
    }, 3000);
  };

  const onScanned = (result: BarcodeScanningResult): void => {
    if (busy.current || !userId || !debouncer.accept(result.data)) return;
    const parsed = parseQrPayload(result.data);
    if (!parsed.ok) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showMessage(t('scan.notCpm'));
      return;
    }
    busy.current = true;
    void (async () => {
      try {
        // Saved on the device BEFORE anything else: a scan is never lost (OFFLINE G1).
        const { item, room } = await captureScan(parsed.token, {
          queue: services.queue,
          userId,
          clockOffsetMs: services.clock.get(),
          rooms: services.roomsCache.get(userId),
          uuid: () => Crypto.randomUUID(),
          sha256Hex: async (text) => (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text)).toLowerCase(),
          now: () => new Date(),
        });
        await services.refreshQueue();
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        AccessibilityInfo.announceForAccessibility(room ? t('scan.scanned', { room: room.name }) : t('scan.roomScanned'));
        router.push({ pathname: '/checklist', params: { scanId: item.scanId } });
      } catch (error: unknown) {
        logger.error('saving a scan failed', { error: String(error) });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        showMessage(t('scan.saveFailed'));
      } finally {
        busy.current = false;
      }
    })();
  };

  if (!permission) {
    return <Screen>{null}</Screen>;
  }

  if (!permission.granted) {
    return (
      <Screen>
        <EmptyState
          icon="camera"
          title={t('scan.cameraNeeded')}
          message={
            permission.canAskAgain
              ? t('scan.cameraWhy')
              : t('scan.cameraOff')
          }
        />
        {permission.canAskAgain ? (
          <Button label={t('scan.allowCamera')} icon="camera" onPress={() => void requestPermission()} testID="allow-camera" />
        ) : (
          <Button label={t('scan.openSettings')} onPress={() => void Linking.openSettings()} />
        )}
      </Screen>
    );
  }

  return (
    <View style={styles.root}>
      {focused ? <StatusBar style="light" /> : null}
      {/* Only one camera may run at a time: it runs only while this tab is in front. */}
      {focused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={onScanned}
        />
      ) : null}
      <SafeAreaView style={styles.overlay} edges={['top']}>
        <View style={styles.topRow}>
          <Pressable
            onPress={() => {
              router.navigate('/');
            }}
            accessibilityRole="button"
            accessibilityLabel={t('scan.closeScanner')}
            style={styles.roundButton}
            testID="scan-close"
          >
            <Icon name="close" size={22} color="onCamera" />
          </Pressable>
          <Pressable
            onPress={toggleTorch}
            accessibilityRole="switch"
            accessibilityState={{ checked: torch }}
            accessibilityLabel={t('scan.flash')}
            style={[styles.flashPill, torch && styles.lightOn]}
            testID="scan-flash"
          >
            <Icon name="flash" size={18} color={torch ? 'camera' : 'onCamera'} />
            <Text variant="label" color={torch ? 'camera' : 'onCamera'}>
              {t('scan.flash')}
            </Text>
          </Pressable>
        </View>
        {!online ? (
          <View style={styles.offline} accessibilityRole="text">
            <Icon name="offline" size={14} color="pending" />
            <Text variant="label" color="onCamera">
              {t('scan.offline')}
            </Text>
          </View>
        ) : null}
        <View style={styles.frameArea} pointerEvents="none">
          {/* Corner brackets, as in the reference design. */}
          <View style={styles.frame}>
            <View style={[styles.corner, styles.topLeft]} />
            <View style={[styles.corner, styles.topRight]} />
            <View style={[styles.corner, styles.bottomLeft]} />
            <View style={[styles.corner, styles.bottomRight]} />
          </View>
          <View style={styles.hint}>
            <Text variant="label" color="onCamera" align="center">
              {t('scan.hint')}
            </Text>
          </View>
        </View>
        <View style={styles.bottomRow}>
          {message ? (
            <View style={styles.toast} accessibilityRole="alert">
              <Icon name="warning" size={16} color="pending" />
              <Text variant="label" color="onCamera">
                {message}
              </Text>
            </View>
          ) : null}
          <Pressable
            onPress={toggleTorch}
            accessibilityRole="switch"
            accessibilityState={{ checked: torch }}
            accessibilityLabel={t('scan.torch')}
            style={[styles.torchButton, torch && styles.lightOn]}
            testID="scan-torch"
          >
            <Icon name="torch" size={22} color={torch ? 'camera' : 'onCamera'} />
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const ROUND = TOUCH_TARGET;
const CORNER = 28;
const STROKE = 2;

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.camera },
  overlay: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  roundButton: { width: ROUND, height: ROUND, borderRadius: radius.md, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center' },
  flashPill: { flexDirection: 'row', gap: spacing.xs, minHeight: TOUCH_TARGET, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center' },
  lightOn: { backgroundColor: colors.onCamera },
  offline: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', backgroundColor: colors.scrim, paddingHorizontal: spacing.sm, minHeight: 28, borderRadius: radius.sm, marginTop: spacing.md },
  // Centred in the space between the top and bottom rows.
  frameArea: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  // Plain caption, readable over a bright camera view too.
  hint: { backgroundColor: colors.scrim, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.sm },
  frame: { width: sizes.scanFrame, height: sizes.scanFrame },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.onCamera },
  topLeft: { top: 0, left: 0, borderTopWidth: STROKE, borderLeftWidth: STROKE, borderTopLeftRadius: radius.sm },
  topRight: { top: 0, right: 0, borderTopWidth: STROKE, borderRightWidth: STROKE, borderTopRightRadius: radius.sm },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: STROKE, borderLeftWidth: STROKE, borderBottomLeftRadius: radius.sm },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: STROKE, borderRightWidth: STROKE, borderBottomRightRadius: radius.sm },
  bottomRow: { alignItems: 'center', gap: spacing.md, paddingBottom: spacing.xxl },
  torchButton: { width: sizes.scanButton, height: sizes.scanButton, borderRadius: sizes.scanButton / 2, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.scrim, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md },
}),
);
