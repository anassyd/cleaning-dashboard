import {
  auditEntrySchema,
  auditVerifyResponseSchema,
  occurrenceSchema,
  paginatedSchema,
  profileSchema,
  roomChecklistSchema,
  type UpdateRoomChecklistBody,
  scanSchema,
  scheduleSchema,
  staffItemSchema,
  staffResponseSchema,
  type CreateStaffBody,
  type UpdateStaffBody,
  summaryResponseSchema,
  trendsResponseSchema,
  type CreateScheduleBody,
  type UpdateScheduleBody,
} from '@cpm/shared';
import type { ApiClient, DownloadedFile } from './client';
import { dashboardRoomDetailSchema, dashboardRoomSchema, type RoomPriority } from './schemas';

const roomsPageSchema = paginatedSchema(dashboardRoomSchema);
const scansPageSchema = paginatedSchema(scanSchema);
const occurrencesPageSchema = paginatedSchema(occurrenceSchema);
const auditPageSchema = paginatedSchema(auditEntrySchema);

export interface RoomsQuery {
  page?: number;
  pageSize?: number;
  search?: string | undefined;
  floor?: number | undefined;
  includeInactive?: boolean;
}

export interface RoomInput {
  name: string;
  floor: number;
  isActive?: boolean;
  priority?: RoomPriority;
}

export interface RoomPatch {
  name?: string;
  floor?: number;
  isActive?: boolean;
  priority?: RoomPriority;
  regenerateQr?: true;
}

export interface PeriodQuery {
  page?: number;
  pageSize?: number;
  roomId?: string | undefined;
  userId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export interface OverdueQuery extends PeriodQuery {
  from: string;
  to: string;
  status?: 'overdue' | 'missed' | undefined;
}

/** Every endpoint the dashboard calls, typed by the shared contract (API_SPECIFICATION.md). */
export function createEndpoints(client: ApiClient) {
  return {
    auth: {
      me: () => client.get('/auth/me', profileSchema),
    },
    rooms: {
      list: (query: RoomsQuery) => client.get('/rooms', roomsPageSchema, { ...query }),
      get: (id: string) => client.get(`/rooms/${encodeURIComponent(id)}`, dashboardRoomDetailSchema),
      create: (input: RoomInput) => client.post('/rooms', dashboardRoomSchema, input),
      update: (id: string, patch: RoomPatch) => client.patch(`/rooms/${encodeURIComponent(id)}`, dashboardRoomSchema, patch),
      uploadPhoto: (id: string, file: File) => {
        const form = new FormData();
        form.append('photo', file);
        return client.upload(`/rooms/${encodeURIComponent(id)}/photo`, dashboardRoomSchema, form);
      },
      removePhoto: (id: string) => client.delete(`/rooms/${encodeURIComponent(id)}/photo`, dashboardRoomSchema),
      getChecklist: (id: string) => client.get(`/rooms/${encodeURIComponent(id)}/checklist`, roomChecklistSchema),
      saveChecklist: (id: string, body: UpdateRoomChecklistBody) =>
        client.put(`/rooms/${encodeURIComponent(id)}/checklist`, roomChecklistSchema, body),
      /** Every room (the API caps a page at 100), for selects and the print sheet. */
      async all(includeInactive: boolean) {
        const pageSize = 100;
        const first = await client.get('/rooms', roomsPageSchema, { page: 1, pageSize, includeInactive });
        const items = [...first.items];
        const pages = Math.min(Math.ceil(first.total / pageSize), 50);
        for (let page = 2; page <= pages; page += 1) {
          const next = await client.get('/rooms', roomsPageSchema, { page, pageSize, includeInactive });
          items.push(...next.items);
        }
        return items;
      },
    },
    schedules: {
      create: (roomId: string, body: CreateScheduleBody) =>
        client.post(`/rooms/${encodeURIComponent(roomId)}/schedules`, scheduleSchema, body),
      update: (id: string, body: UpdateScheduleBody) => client.patch(`/schedules/${encodeURIComponent(id)}`, scheduleSchema, body),
    },
    staff: {
      /** Active staff by default; `includeInactive` adds deactivated accounts (D-50). */
      list: (query: { includeInactive?: boolean; search?: string | undefined } = {}) => client.get('/staff', staffResponseSchema, { ...query }),
      create: (body: CreateStaffBody) => client.post('/staff', staffItemSchema, body),
      update: (id: string, body: UpdateStaffBody) => client.patch(`/staff/${encodeURIComponent(id)}`, staffItemSchema, body),
    },
    scans: {
      list: (query: PeriodQuery) => client.get('/scans', scansPageSchema, { ...query }),
    },
    reports: {
      summary: (date?: string) => client.get('/reports/summary', summaryResponseSchema, { date }),
      trends: (days: 7 | 14 | 30) => client.get('/reports/trends', trendsResponseSchema, { days }),
      overdue: (query: OverdueQuery) => client.get('/reports/overdue', occurrencesPageSchema, { ...query }),
      proof: (query: { roomId: string; from: string; to: string; format: 'csv' | 'pdf' }): Promise<DownloadedFile> =>
        client.download('/reports/proof', { ...query }),
    },
    audit: {
      list: (query: PeriodQuery) => client.get('/audit', auditPageSchema, { ...query }),
      verify: () => client.get('/audit/verify', auditVerifyResponseSchema),
    },
  };
}

export type Endpoints = ReturnType<typeof createEndpoints>;
