---
name: mobile-development
description: Project conventions for building the Expo/React Native app in mobile — Expo Router structure, auth-gated route groups, TanStack Query hooks, Zustand stores, typed API client with token refresh, SecureStore, Reanimated, and mobile testing. Use when implementing or modifying mobile screens, hooks, stores or API integration. For Expo API details defer to the pre-installed expo-* skills and docs.expo.dev.
---

# Mobile Development (project conventions)

Use alongside the pre-installed skills: `expo-overview` (entry point), `expo-router`, `expo-data-fetching`, `expo-animation`, `expo-design-system`, `vercel-react-native-skills`. Check the installed SDK (`npx expo --version`, `package.json`) before using any API.

## Setup facts (verify against the docs at use time)
- Create the app: `npx create-expo-app@latest mobile` (default TypeScript template with Expo Router).
- Install libraries with `npx expo install expo-secure-store react-native-reanimated @tanstack/react-query zustand`. `zustand` and `@tanstack/react-query` are plain npm packages that `expo install` also handles.
- Reanimated 4 requires the New Architecture and `react-native-worklets`. Follow the docs for the installed version.
- Testing: `npx expo install jest-expo jest @types/jest --dev` and `@testing-library/react-native` (see https://docs.expo.dev/develop/unit-testing/).

## Feature slice layout
```
src/features/users/
  api/users.api.ts        // request functions (typed)
  api/users.queries.ts    // query keys + useQuery/useMutation hooks
  components/UserCard.tsx
  store/users-filter.store.ts   // UI-only state (filters, selection)
  types.ts
  __tests__/
```

## API client sketch (`src/lib/api/client.ts`)
```ts
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string,
              public details?: { path: string; message: string }[]) { super(message); }
}

let refreshPromise: Promise<boolean> | null = null; // single-flight refresh

export async function apiFetch<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = useAuthStore.getState().accessToken;
  // Routes have no prefix (API_SPECIFICATION.md). Responses are validated with the shared Zod schemas.
  const res = await fetch(`${process.env.EXPO_PUBLIC_API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...init.headers },
  });
  if (res.status === 401 && retry) {
    // Supabase refreshes the session; we only store the new tokens in SecureStore.
    refreshPromise ??= refreshSupabaseSession().finally(() => { refreshPromise = null; });
    if (await refreshPromise) return apiFetch<T>(path, init, false);
    await signOut(); // clears SecureStore and the auth store; the offline scan queue is kept
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Flat error shape: { statusCode, error, message, code?, details? } (API_SPECIFICATION.md)
    const e = (body ?? {}) as { code?: string; message?: string; details?: { path: string; message: string }[] };
    throw new ApiError(res.status, e.code ?? 'UNKNOWN', e.message ?? 'Request failed', e.details);
  }
  return body as T;
}
```

## Query hook pattern
```ts
export const userKeys = { all: ['users'] as const, detail: (id: string) => [...userKeys.all, id] as const };

export function useUser(id: string) {
  return useQuery({ queryKey: userKeys.detail(id), queryFn: () => apiFetch<User>(`/users/${id}`) });
}
export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateUserInput) => apiFetch<User>(`/users/${input.id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: userKeys.all }),
  });
}
```
QueryClient defaults: `retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2`.

## Auth flow
- Boot: read the refresh token from SecureStore, refresh, then set the status to `authenticated` or `unauthenticated` (the splash screen stays visible until then).
- `src/app/_layout.tsx` gates the `(app)` and `(auth)` groups on `useAuthStore((s) => s.status)`, using `Stack.Protected` if it's supported by the installed Expo Router, else `<Redirect>`.
- Sign out: `SecureStore.deleteItemAsync`, reset the store, `queryClient.clear()`.

## Checklist (per screen or feature)
- [ ] Route file is thin. Logic lives in feature hooks.
- [ ] Loading, empty, error+retry and offline states are handled.
- [ ] Server state is in React Query only. UI state is in Zustand, with selectors.
- [ ] Tokens are only in SecureStore or in memory.
- [ ] Theme tokens only. Accessibility props are on every interactive element.
- [ ] Unbounded lists are virtualized.
- [ ] Tests cover rendering states and user interactions.

## Gates
```bash
cd mobile && npx tsc --noEmit && npx expo lint && npm test -- --watchAll=false && npx expo-doctor && npx expo export --platform android
```

## Acceptance criteria
Each PRD acceptance criterion is demonstrable, all gates pass with real output, and no mock data is left in production code paths.
