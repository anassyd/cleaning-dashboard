import type { MyRoomsResponse } from '@cpm/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useServices } from '@/lib/services';
import { useSessionStore } from '@/lib/stores';

/**
 * Today's rooms (GET /rooms/my). Every successful answer is cached on the device (D-14), so the
 * list is still there offline and the scanner can recognise rooms without a network.
 */
export function useMyRooms() {
  const { endpoints, roomsCache } = useServices();
  const userId = useSessionStore((state) => state.user?.id ?? null);
  const [cached, setCached] = useState<MyRoomsResponse | null>(() => (userId ? roomsCache.get(userId) : null));

  useEffect(() => {
    if (!userId || roomsCache.get(userId)) return;
    let alive = true;
    void roomsCache.load(userId).then((value) => {
      if (alive) setCached(value);
    });
    return () => {
      alive = false;
    };
  }, [roomsCache, userId]);

  const query = useQuery({
    queryKey: ['rooms', 'my', userId],
    enabled: userId !== null,
    queryFn: async () => {
      const data = await endpoints.myRooms();
      if (userId) await roomsCache.save(userId, data);
      setCached(data);
      return data;
    },
  });

  return {
    data: query.data ?? cached,
    /** The list on screen comes from the device, not from a fresh server answer. */
    fromCache: !query.data && cached !== null,
    isLoading: query.isLoading && cached === null,
    isRefetching: query.isRefetching,
    error: query.error,
    refetch: query.refetch,
  };
}
