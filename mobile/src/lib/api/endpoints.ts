import {
  messageResponseSchema,
  myRoomsResponseSchema,
  paginatedSchema,
  profileSchema,
  registerResponseSchema,
  scanSchema,
  sessionSchema,
  syncResponseSchema,
  type MyRoomsResponse,
  type Profile,
  type Scan,
  type ScanInput,
  type Session,
  type SyncResult,
} from '@cpm/shared';
import type { z } from 'zod';
import type { ApiClient } from './client';

const scanPageSchema = paginatedSchema(scanSchema);
export type ScanPage = z.infer<typeof scanPageSchema>;
export type RegisterResult = z.infer<typeof registerResponseSchema>;

/**
 * The photo file. On the phone: an expo-file-system File (a Blob), as SDK 58's fetch requires;
 * the old React Native { uri, name, type } object is refused there ("Unsupported FormDataPart").
 */
export type PhotoPart = Blob;

/** Typed calls for every route the mobile app uses (API_SPECIFICATION). */
export function createEndpoints(client: ApiClient) {
  return {
    login: (email: string, password: string): Promise<Session> =>
      client.request('/auth/login', { method: 'POST', body: { email, password }, schema: sessionSchema, auth: false }),

    register: (name: string, email: string, password: string): Promise<RegisterResult> =>
      client.request('/auth/register', { method: 'POST', body: { name, email, password }, schema: registerResponseSchema, auth: false }),

    forgotPassword: (email: string): Promise<{ message: string }> =>
      client.request('/auth/forgot-password', { method: 'POST', body: { email }, schema: messageResponseSchema, auth: false }),

    refresh: (refreshToken: string): Promise<Session> =>
      client.request('/auth/refresh', { method: 'POST', body: { refreshToken }, schema: sessionSchema, auth: false }),

    logout: (): Promise<void> => client.request('/auth/logout', { method: 'POST' }),

    me: (): Promise<Profile> => client.request('/auth/me', { schema: profileSchema }),

    myRooms: (date?: string): Promise<MyRoomsResponse> =>
      client.request('/rooms/my', { query: { date }, schema: myRoomsResponseSchema }),

    /** The only way scans reach the server: the offline queue, in batches (OFFLINE §5). */
    syncScans: (scans: ScanInput[]): Promise<{ results: SyncResult[]; serverTime: string }> =>
      client.request('/scans/sync', { method: 'POST', body: { scans }, schema: syncResponseSchema }),

    uploadPhoto: (scanId: string, photo: PhotoPart): Promise<Scan> => {
      const form = new FormData();
      form.append('photo', photo, 'photo.jpg');
      return client.request(`/scans/${scanId}/photo`, { method: 'POST', formData: form, schema: scanSchema });
    },

    myScans: (page: number, pageSize = 20): Promise<ScanPage> =>
      client.request('/scans/my', { query: { page, pageSize }, schema: scanPageSchema }),
  };
}

export type Endpoints = ReturnType<typeof createEndpoints>;
