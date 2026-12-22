import { describe, expect, it } from 'vitest';
import { addDays, daysBetweenInclusive, facilityDate, formatDuration, presetRange } from './dates';
import { appRoleOf } from './jwt';
import { fakeJwt } from '../test/fixtures';

describe('dates', () => {
  it('uses the facility time zone for "today" (Cairo is ahead of UTC)', () => {
    expect(facilityDate(new Date('2026-12-23T23:30:00Z'))).toBe('2026-12-24');
  });

  it('builds preset ranges', () => {
    expect(presetRange('today', '2026-12-24')).toEqual({ from: '2026-12-24', to: '2026-12-24' });
    expect(presetRange('7d', '2026-12-24')).toEqual({ from: '2026-12-18', to: '2026-12-24' });
    expect(presetRange('month', '2026-12-24')).toEqual({ from: '2026-12-01', to: '2026-12-24' });
  });

  it('does calendar arithmetic', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetweenInclusive('2026-12-01', '2026-12-24')).toBe(24);
    expect(formatDuration(102)).toBe('1h 42m');
  });
});

describe('jwt', () => {
  it('reads the app_role claim, not the reserved role claim', () => {
    expect(appRoleOf(fakeJwt({ role: 'authenticated', app_role: 'admin' }))).toBe('admin');
    expect(appRoleOf(fakeJwt({ role: 'authenticated' }))).toBeNull();
    expect(appRoleOf('not-a-jwt')).toBeNull();
  });
});
