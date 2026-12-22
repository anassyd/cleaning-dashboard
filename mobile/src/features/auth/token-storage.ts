import { roleSchema } from '@cpm/shared';
import { z } from 'zod';

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  /** Epoch seconds. */
  expiresAt: number;
  user: { id: string; email: string; name: string; role: 'staff' | 'admin' };
}

/** Where the session lives at rest. On the phone: SecureStore only (rules/mobile.md). */
export interface TokenStorage {
  load(): Promise<StoredSession | null>;
  save(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
}

/** SecureStore keys, kept separate so each value stays small (MOBILE §3). */
export const SECURE_KEYS = {
  accessToken: 'cpm.access_token',
  refreshToken: 'cpm.refresh_token',
  expiresAt: 'cpm.expires_at',
  user: 'cpm.user',
} as const;

const userSchema = z.object({ id: z.string(), email: z.string(), name: z.string(), role: roleSchema });

/** A minimal SecureStore surface, so this file can be tested without the native module. */
export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export class SecureTokenStorage implements TokenStorage {
  constructor(private readonly store: SecureStoreLike) {}

  async load(): Promise<StoredSession | null> {
    const [accessToken, refreshToken, expiresAt, user] = await Promise.all([
      this.store.getItemAsync(SECURE_KEYS.accessToken),
      this.store.getItemAsync(SECURE_KEYS.refreshToken),
      this.store.getItemAsync(SECURE_KEYS.expiresAt),
      this.store.getItemAsync(SECURE_KEYS.user),
    ]);
    if (!accessToken || !refreshToken || !expiresAt || !user) return null;
    let parsedUser: unknown;
    try {
      parsedUser = JSON.parse(user);
    } catch {
      return null;
    }
    const profile = userSchema.safeParse(parsedUser);
    const expires = Number(expiresAt);
    if (!profile.success || !Number.isFinite(expires)) return null;
    return { accessToken, refreshToken, expiresAt: expires, user: profile.data };
  }

  async save(session: StoredSession): Promise<void> {
    await Promise.all([
      this.store.setItemAsync(SECURE_KEYS.accessToken, session.accessToken),
      this.store.setItemAsync(SECURE_KEYS.refreshToken, session.refreshToken),
      this.store.setItemAsync(SECURE_KEYS.expiresAt, String(session.expiresAt)),
      this.store.setItemAsync(SECURE_KEYS.user, JSON.stringify(session.user)),
    ]);
  }

  async clear(): Promise<void> {
    await Promise.all(Object.values(SECURE_KEYS).map((key) => this.store.deleteItemAsync(key)));
  }
}

export class MemoryTokenStorage implements TokenStorage {
  private value: StoredSession | null = null;

  load(): Promise<StoredSession | null> {
    return Promise.resolve(this.value ? { ...this.value, user: { ...this.value.user } } : null);
  }

  save(session: StoredSession): Promise<void> {
    this.value = { ...session, user: { ...session.user } };
    return Promise.resolve();
  }

  clear(): Promise<void> {
    this.value = null;
    return Promise.resolve();
  }
}
