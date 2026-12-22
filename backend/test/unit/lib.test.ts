import { scheduleShapeIssues } from '@cpm/shared';
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { AppError } from '../../src/lib/app-error.js';
import { escapeCsvCell, toCsv } from '../../src/lib/csv.js';
import { UnexpectedDbError, domainCode, toAppError } from '../../src/lib/db-errors.js';
import { detectImageType } from '../../src/lib/image-type.js';
import { addDays, daysBetween, formatLocal, todayIn, toHHmm, toUtcIso } from '../../src/lib/time.js';
import { proofFileName, slug } from '../../src/modules/reports/proof-export.js';
import { JPEG, PNG_HEADER } from '../helpers/multipart.js';

describe('csv', () => {
  it('neutralises cells that a spreadsheet would run as a formula', () => {
    expect(escapeCsvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(escapeCsvCell('+1')).toBe(`'+1`);
    expect(escapeCsvCell('-2')).toBe(`'-2`);
    expect(escapeCsvCell('@cmd')).toBe(`'@cmd`);
  });

  it('does not alter numbers, even negative ones', () => {
    expect(escapeCsvCell(-5)).toBe('-5');
    expect(escapeCsvCell(3)).toBe('3');
  });

  it('quotes commas, quotes and new lines, and leaves empty cells empty', () => {
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell('two\nlines')).toBe('"two\nlines"');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  it('joins rows with CRLF and ends with a line break', () => {
    expect(toCsv([['a', 1], ['b', true]])).toBe('a,1\r\nb,true\r\n');
  });
});

describe('image type detection by magic bytes', () => {
  it('recognises JPEG, PNG and WebP', () => {
    expect(detectImageType(JPEG)).toEqual({ mime: 'image/jpeg', ext: 'jpg' });
    expect(detectImageType(PNG_HEADER)).toEqual({ mime: 'image/png', ext: 'png' });
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')]);
    expect(detectImageType(webp)).toEqual({ mime: 'image/webp', ext: 'webp' });
  });

  it('rejects anything else, whatever name or type the client claimed', () => {
    expect(detectImageType(Buffer.from('<?xml version="1.0"?><svg/>'))).toBeNull();
    expect(detectImageType(Buffer.from('GIF89a'))).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });
});

describe('time helpers', () => {
  it('computes today in the facility time zone, not in UTC', () => {
    // 23:30 UTC on 2026-12-20 is already 01:30 on 2026-12-21 in Cairo (UTC+2).
    expect(todayIn('Africa/Cairo', new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-21');
    expect(todayIn('UTC', new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-20');
  });

  it('adds days and measures spans across month ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30);
  });

  it('normalises Postgres timestamps to UTC ISO and formats local time', () => {
    expect(toUtcIso('2026-12-19 08:30:00+02')).toBe('2026-12-19T06:30:00.000Z');
    expect(toHHmm('08:00:00')).toBe('08:00');
    expect(formatLocal('2026-12-19T06:30:00.000Z', 'Africa/Cairo')).toBe('2026-12-19 08:30:00');
    expect(() => toUtcIso('not a date')).toThrow();
  });
});

describe('database error mapping', () => {
  it('maps SQL domain codes to API errors with the documented status', () => {
    const cases: [string, number, string][] = [
      ['QR_TOKEN_INVALID', 422, 'QR_TOKEN_INVALID'],
      ['SCANNED_AT_OUT_OF_RANGE', 422, 'SCANNED_AT_OUT_OF_RANGE'],
      ['ROOM_NOT_ASSIGNED', 403, 'ROOM_NOT_ASSIGNED'],
      ['SCAN_ID_CONFLICT', 409, 'SCAN_ID_CONFLICT'],
      ['PHOTO_ALREADY_ATTACHED', 409, 'PHOTO_ALREADY_ATTACHED'],
      ['ASSIGNEE_NOT_STAFF', 400, 'ASSIGNEE_NOT_STAFF'],
      ['SCAN_NOT_FOUND', 404, 'NOT_FOUND'],
      ['ROOM_NOT_FOUND', 404, 'NOT_FOUND'],
    ];
    for (const [sqlMessage, status, code] of cases) {
      const error = toAppError({ code: 'P0001', message: sqlMessage });
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ statusCode: status, code });
    }
  });

  it('uses the per-call meaning of a unique violation', () => {
    expect(toAppError({ code: '23505', message: 'dup' }, { uniqueViolation: 'ROOM_NAME_TAKEN' })).toMatchObject({ statusCode: 409, code: 'ROOM_NAME_TAKEN' });
  });

  it('treats check and format violations as validation errors, and RLS refusals as forbidden', () => {
    expect(toAppError({ code: '23514', message: 'check' })).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
    expect(toAppError({ code: '22P02', message: 'bad uuid' })).toMatchObject({ statusCode: 400 });
    expect(toAppError({ code: '42501', message: 'rls' })).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });

  it('never turns an unknown database error into a client error', () => {
    const unknownDomain = toAppError({ code: 'P0001', message: 'SOMETHING_NEW' });
    expect(unknownDomain).toBeInstanceOf(UnexpectedDbError);
    expect(toAppError({ code: '08006', message: 'connection failure' })).toBeInstanceOf(UnexpectedDbError);
    expect(domainCode(null)).toBeUndefined();
  });
});

describe('schedule shape (shared rule)', () => {
  it('accepts a daily schedule and a weekly schedule with days', () => {
    expect(scheduleShapeIssues({ frequency: 'daily', daysOfWeek: null, windowStart: '08:00', windowEnd: '09:00' })).toEqual([]);
    expect(scheduleShapeIssues({ frequency: 'weekly', daysOfWeek: [1, 3, 5], windowStart: '08:00', windowEnd: '09:00' })).toEqual([]);
  });

  it('rejects overnight or empty windows', () => {
    expect(scheduleShapeIssues({ frequency: 'daily', windowStart: '22:00', windowEnd: '02:00' })[0]?.path).toBe('windowEnd');
    expect(scheduleShapeIssues({ frequency: 'daily', windowStart: '08:00', windowEnd: '08:00' })[0]?.path).toBe('windowEnd');
  });

  it('requires unique days for weekly and no days for daily', () => {
    expect(scheduleShapeIssues({ frequency: 'weekly', daysOfWeek: [], windowStart: '08:00', windowEnd: '09:00' })[0]?.path).toBe('daysOfWeek');
    expect(scheduleShapeIssues({ frequency: 'weekly', daysOfWeek: [1, 1], windowStart: '08:00', windowEnd: '09:00' })[0]?.path).toBe('daysOfWeek');
    expect(scheduleShapeIssues({ frequency: 'daily', daysOfWeek: [2], windowStart: '08:00', windowEnd: '09:00' })[0]?.path).toBe('daysOfWeek');
  });
});

describe('environment', () => {
  const base = { SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_ANON_KEY: 'x'.repeat(30) };

  it('applies defaults and splits the CORS list', () => {
    const env = loadEnv({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test' });
    expect(env.PORT).toBe(3000);
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
    expect(env.TRUST_PROXY).toBe(false);
  });

  it('refuses a missing key, a bad URL, and plain http in production', () => {
    expect(() => loadEnv({ SUPABASE_URL: 'http://127.0.0.1:54321' })).toThrow(/SUPABASE_ANON_KEY/);
    expect(() => loadEnv({ ...base, CORS_ORIGINS: 'not a url' })).toThrow(/CORS_ORIGINS/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/https/);
  });
});

describe('proof file names', () => {
  it('builds a safe, predictable file name', () => {
    expect(slug('Room 101')).toBe('room-101');
    expect(slug('../../etc')).toBe('etc');
    expect(slug('***')).toBe('room');
    expect(proofFileName({ room: { id: 'x', name: 'Room 105', floor: 1 }, from: '2026-12-17', to: '2026-12-24' }, 'csv')).toBe(
      'proof_room-105_2026-12-17_2026-12-24.csv',
    );
  });
});
