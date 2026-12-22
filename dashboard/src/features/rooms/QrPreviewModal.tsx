import { Link } from 'react-router';
import { Modal } from '../../components/ui/Modal';
import { PrinterIcon } from '../../components/ui/icons';
import type { DashboardRoom } from '../../lib/api';
import { QrImage } from './QrImage';
import { useT } from '../../lib/i18n';

/** Shows a room's (new) QR code with a print shortcut. */
export function QrPreviewModal({ room, onClose }: { room: DashboardRoom | null; onClose: () => void }) {
  const { t } = useT();
  return (
    <Modal isOpen={room !== null} onClose={onClose} title={room ? t('qr.titleNamed', { name: room.name }) : t('qr.title')} size="sm">
      {room ? (
        <div className="flex flex-col items-center gap-4">
          <QrImage payload={room.qrPayload} roomName={room.name} className="w-60 rounded-xl border border-line" />
          <p className="text-center text-xs text-ink-muted">{t('common.floorN', { floor: room.floor })} · {t('qr.scanOnEntry')}</p>
          <Link
            to={`/rooms/print?ids=${room.id}`}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-on-primary shadow-sm hover:bg-primary-hover [&_svg]:size-4"
          >
            <PrinterIcon /> {t('qr.print')}
          </Link>
        </div>
      ) : null}
    </Modal>
  );
}
