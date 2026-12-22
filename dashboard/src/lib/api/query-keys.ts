/** One place for TanStack Query keys, so mutations invalidate the right caches. */
export const queryKeys = {
  me: ['me'] as const,
  summary: (date: string) => ['summary', date] as const,
  trends: (days: number) => ['trends', days] as const,
  rooms: ['rooms'] as const,
  roomsList: (params: object) => ['rooms', 'list', params] as const,
  roomsAll: (includeInactive: boolean) => ['rooms', 'all', includeInactive] as const,
  room: (id: string) => ['rooms', 'detail', id] as const,
  roomChecklist: (id: string) => ['rooms', 'checklist', id] as const,
  staff: ['staff'] as const,
  staffManage: (params: object) => ['staff', 'manage', params] as const,
  scans: (params: object) => ['scans', params] as const,
  overdue: (params: object) => ['overdue', params] as const,
  audit: (params: object) => ['audit', params] as const,
  liveFeed: ['scans', 'live-feed'] as const,
};
