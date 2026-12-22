import type { Session } from '@cpm/shared';
import { ApiError } from '@/lib/api/api-error';
import type { Endpoints } from '@/lib/api/endpoints';
import { AdminAccountError, SessionManager, type SessionState } from './session-manager';
import { MemoryTokenStorage, SECURE_KEYS, SecureTokenStorage, type SecureStoreLike } from './token-storage';

const NOW = Date.UTC(2026, 11, 20, 9, 0, 0);

function session(role: 'staff' | 'admin' = 'staff', expiresInS = 3600, suffix = '1'): Session {
  return {
    accessToken: `access-${suffix}`,
    refreshToken: `refresh-${suffix}`,
    expiresAt: NOW / 1000 + expiresInS,
    tokenType: 'bearer',
    user: { id: 'a0000000-0000-4000-8000-000000000011', email: 's@example.test', name: 'Staff', role },
  };
}

function setup(endpoints: Partial<Endpoints>) {
  const storage = new MemoryTokenStorage();
  const states: SessionState[] = [];
  let signedOut = 0;
  const manager = new SessionManager({ storage, onState: (state) => states.push(state), onSignedOut: () => { signedOut += 1; }, now: () => NOW });
  manager.attach(endpoints as Endpoints);
  return { manager, storage, states, signedOut: () => signedOut };
}

describe('SessionManager', () => {
  it('signs a staff member in and keeps the session in storage', async () => {
    const { manager, storage } = setup({ login: () => Promise.resolve(session()) });
    await manager.login('s@example.test', 'Passw0rd');
    expect(manager.current).toMatchObject({ status: 'signedIn', user: { role: 'staff' } });
    expect(manager.getAccessToken()).toBe('access-1');
    expect(await storage.load()).toMatchObject({ refreshToken: 'refresh-1' });
  });

  it('refuses an admin account on the phone, revokes its session and stores nothing (Q-26)', async () => {
    const logout = jest.fn(() => Promise.resolve());
    const { manager, storage } = setup({ login: () => Promise.resolve(session('admin')), logout });
    await expect(manager.login('a@example.test', 'x')).rejects.toBeInstanceOf(AdminAccountError);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(await storage.load()).toBeNull();
    expect(manager.current).toMatchObject({ status: 'signedOut', notice: 'adminAccount' });
  });

  it('starts signed out when nothing is stored', async () => {
    const { manager } = setup({});
    await manager.restore();
    expect(manager.current.status).toBe('signedOut');
  });

  it('starts offline with a stored session, even if it expired: scanning must keep working', async () => {
    const { manager, storage } = setup({ refresh: () => Promise.reject(new ApiError(0, 'NETWORK_ERROR', 'offline')) });
    const stale = session('staff', -10);
    await storage.save({ accessToken: stale.accessToken, refreshToken: stale.refreshToken, expiresAt: stale.expiresAt, user: stale.user });
    await manager.restore();
    expect(manager.current.status).toBe('signedIn');
    expect(await storage.load()).not.toBeNull();
  });

  it('renews an expiring session at start-up', async () => {
    const { manager, storage } = setup({ refresh: () => Promise.resolve(session('staff', 3600, '2')) });
    const stale = session('staff', 30);
    await storage.save({ accessToken: stale.accessToken, refreshToken: stale.refreshToken, expiresAt: stale.expiresAt, user: stale.user });
    await manager.restore();
    expect(manager.getAccessToken()).toBe('access-2');
    expect((await storage.load())?.refreshToken).toBe('refresh-2');
  });

  it('auto-logs out only when the refresh is rejected, and says why', async () => {
    const { manager, storage, signedOut } = setup({ refresh: () => Promise.reject(new ApiError(401, 'AUTH_TOKEN_INVALID', 'revoked')) });
    const stale = session('staff', -10);
    await storage.save({ accessToken: stale.accessToken, refreshToken: stale.refreshToken, expiresAt: stale.expiresAt, user: stale.user });
    await manager.restore();
    expect(manager.current).toMatchObject({ status: 'signedOut', notice: 'expired' });
    expect(await storage.load()).toBeNull();
    expect(signedOut()).toBe(1);
  });

  it('does not refresh when the token is still valid for more than a minute', async () => {
    const refresh = jest.fn();
    const { manager } = setup({ login: () => Promise.resolve(session()), refresh });
    await manager.login('s@example.test', 'x');
    await manager.ensureFresh();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('logs out locally even when the server can\'t be reached', async () => {
    const { manager, storage, signedOut } = setup({
      login: () => Promise.resolve(session()),
      logout: () => Promise.reject(new ApiError(0, 'NETWORK_ERROR', 'offline')),
    });
    await manager.login('s@example.test', 'x');
    await manager.logout();
    expect(manager.current).toMatchObject({ status: 'signedOut', notice: null });
    expect(await storage.load()).toBeNull();
    expect(signedOut()).toBe(1);
  });
});

describe('SecureTokenStorage', () => {
  it('keeps each value under its own SecureStore key and drops a corrupted record', async () => {
    const values = new Map<string, string>();
    const store: SecureStoreLike = {
      getItemAsync: (key) => Promise.resolve(values.get(key) ?? null),
      setItemAsync: (key, value) => { values.set(key, value); return Promise.resolve(); },
      deleteItemAsync: (key) => { values.delete(key); return Promise.resolve(); },
    };
    const storage = new SecureTokenStorage(store);
    const s = session();
    await storage.save({ accessToken: s.accessToken, refreshToken: s.refreshToken, expiresAt: s.expiresAt, user: s.user });
    expect([...values.keys()].sort()).toEqual(Object.values(SECURE_KEYS).sort());
    expect(await storage.load()).toMatchObject({ accessToken: 'access-1' });

    values.set(SECURE_KEYS.user, '{not json');
    expect(await storage.load()).toBeNull();

    await storage.clear();
    expect(values.size).toBe(0);
  });
});
