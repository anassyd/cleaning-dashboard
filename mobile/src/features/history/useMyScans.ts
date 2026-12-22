import { useInfiniteQuery } from '@tanstack/react-query';
import { useServices } from '@/lib/services';
import { useSessionStore } from '@/lib/stores';

export const HISTORY_PAGE_SIZE = 20;

/** The server history (GET /scans/my), newest first, loaded page by page as the list scrolls. */
export function useMyScans() {
  const { endpoints } = useServices();
  const userId = useSessionStore((state) => state.user?.id ?? null);
  return useInfiniteQuery({
    queryKey: ['scans', 'my', userId],
    enabled: userId !== null,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => endpoints.myScans(pageParam, HISTORY_PAGE_SIZE),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
}
