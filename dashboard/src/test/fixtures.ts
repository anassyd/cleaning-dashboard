import type { DashboardRoom } from '../lib/api';

/** An unsigned JWT-shaped token carrying the given claims (the dashboard never verifies tokens). */
export function fakeJwt(claims: Record<string, unknown>): string {
  const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.signature`;
}

export const ROOM_ID = '11111111-1111-4111-8111-111111111111';
export const STAFF_ID = '22222222-2222-4222-8222-222222222222';
export const ADMIN_ID = '33333333-3333-4333-8333-333333333333';

export function room(overrides: Partial<DashboardRoom> = {}): DashboardRoom {
  return {
    id: ROOM_ID,
    name: 'Room 101',
    floor: 1,
    isActive: true,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    qrToken: 'tok_0123456789abcdefghijklmnop',
    qrPayload: 'cpm:v1:tok_0123456789abcdefghijklmnop',
    schedulesCount: 2,
    priority: 'medium',
    photoUrl: null,
    ...overrides,
  };
}
