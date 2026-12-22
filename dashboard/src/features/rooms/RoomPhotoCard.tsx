import { PHOTO_MAX_BYTES, PHOTO_MIME_TYPES } from '@cpm/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ImageIcon } from '../../components/ui/icons';
import { api, type DashboardRoomDetail } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { toastError } from '../../lib/toast';
import { translate, useT } from '../../lib/i18n';

/** Room photo upload / remove (owner request; shown once the contract has `photoUrl`). */
export function RoomPhotoCard({ room }: { room: DashboardRoomDetail }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.rooms });

  const upload = useMutation({
    mutationFn: (file: File) => api.rooms.uploadPhoto(room.id, file),
    onSuccess: async () => {
      toast.success(translate('photo.updated'));
      await invalidate();
    },
    onError: (error) => {
      toastError(error, translate('photo.uploadError'));
    },
  });
  const remove = useMutation({
    mutationFn: () => api.rooms.removePhoto(room.id),
    onSuccess: async () => {
      toast.success(translate('photo.removed'));
      setIsConfirmOpen(false);
      await invalidate();
    },
    onError: (error) => {
      toastError(error, translate('photo.removeError'));
    },
  });

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!(PHOTO_MIME_TYPES as readonly string[]).includes(file.type)) {
      toast.error(t('photo.badType'));
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      toast.error(t('photo.tooLarge'));
      return;
    }
    upload.mutate(file);
  }

  return (
    <Card>
      <CardHeader title={t('photo.title')} />
      <div className="space-y-3 p-5">
        {room.photoUrl ? (
          <img src={room.photoUrl} alt={t('photo.alt', { name: room.name })} className="aspect-video w-full rounded-xl object-cover" />
        ) : (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-canvas text-ink-muted">
            <ImageIcon width={24} height={24} />
            <span className="text-xs">{t('photo.none')}</span>
          </div>
        )}
        <input ref={inputRef} type="file" accept={PHOTO_MIME_TYPES.join(',')} className="sr-only" aria-label={t('photo.fileLabel')} onChange={onFile} tabIndex={-1} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" isLoading={upload.isPending} onClick={() => inputRef.current?.click()}>
            {room.photoUrl ? t('photo.replace') : t('photo.upload')}
          </Button>
          {room.photoUrl ? (
            <Button variant="ghost" size="sm" onClick={() => { setIsConfirmOpen(true); }}>
              {t('common.remove')}
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title={t('photo.removeTitle')}
        confirmLabel={t('photo.removeConfirm')}
        tone="danger"
        isPending={remove.isPending}
        onConfirm={() => { remove.mutate(); }}
        onCancel={() => { setIsConfirmOpen(false); }}
      >
        {t('photo.removeBody')}
      </ConfirmDialog>
    </Card>
  );
}
