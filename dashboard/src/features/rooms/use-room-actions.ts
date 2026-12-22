import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, type DashboardRoom } from '../../lib/api';
import type { RoomPatch } from '../../lib/api/endpoints';
import { queryKeys } from '../../lib/api/query-keys';
import { toastError } from '../../lib/toast';
import { translate } from '../../lib/i18n';

/** Room mutations shared by the list and the detail page. Every outcome toasts (spec). */
export function useRoomActions() {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.rooms });

  const setActive = useMutation({
    mutationFn: ({ room, isActive }: { room: DashboardRoom; isActive: boolean }) => api.rooms.update(room.id, { isActive }),
    onSuccess: async (room) => {
      toast.success(translate(room.isActive ? 'rooms.activated' : 'rooms.deactivated', { name: room.name }));
      await invalidate();
    },
    onError: (error) => {
      toastError(error, translate('rooms.statusError'));
    },
  });

  const regenerateQr = useMutation({
    mutationFn: (room: DashboardRoom) => api.rooms.update(room.id, { regenerateQr: true } satisfies RoomPatch),
    onSuccess: async (room) => {
      toast.success(translate('rooms.regenerated', { name: room.name }), { description: translate('rooms.regeneratedDesc') });
      await invalidate();
    },
    onError: (error) => {
      toastError(error, translate('rooms.regenerateError'));
    },
  });

  return { setActive, regenerateQr };
}
