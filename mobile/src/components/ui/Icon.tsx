import { SymbolView } from 'expo-symbols';
import { isLayoutRTL } from '@/lib/i18n';
import { useColors } from '@/theme/theme';
import { type ColorName } from '@/theme/tokens';

/** SF Symbols on iOS, Material Symbols on Android (expo-symbols, SDK 58). */
const ICONS = {
  rooms: { ios: 'building.2', android: 'apartment' },
  scan: { ios: 'qrcode.viewfinder', android: 'qr_code_scanner' },
  history: { ios: 'clock.arrow.circlepath', android: 'history' },
  profile: { ios: 'person.crop.circle', android: 'account_circle' },
  search: { ios: 'magnifyingglass', android: 'search' },
  check: { ios: 'checkmark.circle.fill', android: 'check_circle' },
  warning: { ios: 'exclamationmark.triangle.fill', android: 'warning' },
  sync: { ios: 'arrow.triangle.2.circlepath', android: 'sync' },
  error: { ios: 'xmark.circle.fill', android: 'cancel' },
  camera: { ios: 'camera.fill', android: 'photo_camera' },
  torch: { ios: 'flashlight.on.fill', android: 'flashlight_on' },
  offline: { ios: 'wifi.slash', android: 'wifi_off' },
  clock: { ios: 'clock', android: 'schedule' },
  close: { ios: 'xmark', android: 'close' },
  chevron: { ios: 'chevron.right', android: 'chevron_right' },
  eye: { ios: 'eye', android: 'visibility' },
  eyeOff: { ios: 'eye.slash', android: 'visibility_off' },
  logout: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' },
  photo: { ios: 'photo', android: 'image' },
  sparkles: { ios: 'sparkles', android: 'auto_awesome' },
  home: { ios: 'house', android: 'home' },
  houseCheck: { ios: 'checkmark.seal.fill', android: 'home_work' },
  bed: { ios: 'bed.double.fill', android: 'bed' },
  mail: { ios: 'envelope', android: 'mail' },
  lock: { ios: 'lock', android: 'lock' },
  arrowRight: { ios: 'arrow.right', android: 'arrow_forward' },
  back: { ios: 'chevron.left', android: 'chevron_left' },
  cloudOff: { ios: 'icloud.slash', android: 'cloud_off' },
  info: { ios: 'info.circle', android: 'info' },
  addPhoto: { ios: 'camera.on.rectangle', android: 'add_a_photo' },
  queue: { ios: 'tray.full', android: 'inbox' },
  checkbox: { ios: 'checkmark.square.fill', android: 'check_box' },
  checkboxEmpty: { ios: 'square', android: 'check_box_outline_blank' },
  person: { ios: 'person.fill', android: 'person' },
  calendar: { ios: 'calendar', android: 'calendar_month' },
  checkmark: { ios: 'checkmark', android: 'check' },
  flash: { ios: 'bolt.fill', android: 'flash_on' },
  settings: { ios: 'gearshape', android: 'settings' },
  help: { ios: 'questionmark.circle', android: 'help' },
  trash: { ios: 'trash', android: 'delete' },
  server: { ios: 'server.rack', android: 'dns' },
} as const;

export type IconName = keyof typeof ICONS;

/** Icons that point along the reading direction: mirrored in right-to-left layouts. */
const DIRECTIONAL: ReadonlySet<IconName> = new Set<IconName>(['chevron', 'back', 'arrowRight', 'logout']);

export function Icon({ name, size = 20, color = 'text' }: { name: IconName; size?: number; color?: ColorName }) {
  const colors = useColors();
  const symbol = ICONS[name];
  return (
    <SymbolView
      name={{ ios: symbol.ios, android: symbol.android, web: symbol.android }}
      size={size}
      tintColor={colors[color]}
      style={DIRECTIONAL.has(name) && isLayoutRTL() ? { width: size, height: size, transform: [{ scaleX: -1 }] } : undefined}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}
