import { Skeleton } from '../../components/ui/Skeleton';
import { cn } from '../../components/ui/cn';
import { useQrImage } from './qr';
import { useT } from '../../lib/i18n';

/** A room's QR code, rendered client-side from the payload the API returns (never a third-party service). */
export function QrImage({ payload, roomName, className, width = 600 }: { payload: string; roomName: string; className?: string; width?: number }) {
  const { t } = useT();
  const image = useQrImage(payload, width);
  if (!image) return <Skeleton className={cn('aspect-square', className)} />;
  if (!image.dataUrl) {
    return (
      <div role="img" aria-label={t('qr.unavailableLabel')} className={cn('flex aspect-square items-center justify-center rounded-lg bg-danger-soft p-2 text-center text-[10px] font-semibold text-danger-ink', className)}>
        {t('qr.unavailable')}
      </div>
    );
  }
  return <img src={image.dataUrl} alt={t('qr.alt', { name: roomName })} className={cn('aspect-square bg-white', className)} />;
}
