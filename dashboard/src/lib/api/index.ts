import { env } from '../env';
import { supabase } from '../supabase';
import { createApiClient } from './client';
import { createEndpoints } from './endpoints';

export { ApiError, errorMessage, fieldErrorsOf } from './errors';
export type { DashboardRoom, DashboardRoomDetail, RoomPriority } from './schemas';

/** The dashboard's API, authenticated with the supabase-js session (DASHBOARD §2). */
export const api = createEndpoints(
  createApiClient({
    baseUrl: env.VITE_API_URL,
    getAccessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    refreshSession: async () => {
      const { data, error } = await supabase.auth.refreshSession();
      return error ? null : (data.session?.access_token ?? null);
    },
    onUnauthorized: () => {
      // Local sign-out only (the session is already unusable), then a full reload of /login,
      // which also drops every cached query.
      void supabase.auth.signOut({ scope: 'local' }).finally(() => {
        window.location.assign('/login?expired=1');
      });
    },
  }),
);
