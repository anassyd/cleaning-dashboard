import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/lib/app-error.js';
import { checklistIssues, type TemplateKeys } from '../../src/lib/checklist.js';
import { UnexpectedDbError, toAppError, unwrap } from '../../src/lib/db-errors.js';
import { isUpstreamUnavailable } from '../../src/lib/unavailable.js';

const templates: TemplateKeys = new Map([
  [1, new Set(['floor_mopped', 'bins_emptied', 'supplies_restocked'])],
  [2, new Set(['floor_mopped', 'bins_emptied', 'windows_cleaned'])],
]);
const item = (key: string) => ({ key, label: key, checked: true });

describe('checklist versions (D-37, Q-37)', () => {
  it('accepts an item that was removed later, when the scan declares the old version', () => {
    expect(checklistIssues([item('supplies_restocked')], 1, templates)).toEqual([]);
  });

  it('checks against the declared version, not the newest one', () => {
    expect(checklistIssues([item('supplies_restocked')], 2, templates)[0]).toMatchObject({ path: 'checklist.0.key' });
    expect(checklistIssues([item('windows_cleaned')], 1, templates)[0]).toMatchObject({ path: 'checklist.0.key' });
  });

  it('refuses an unknown version', () => {
    expect(checklistIssues([item('floor_mopped')], 99, templates)).toEqual([{ path: 'checklistVersion', message: 'Unknown checklist version 99' }]);
  });

  it('without a version, accepts a key from any published version and refuses one from none', () => {
    expect(checklistIssues([item('supplies_restocked'), item('windows_cleaned')], undefined, templates)).toEqual([]);
    expect(checklistIssues([item('never_existed')], undefined, templates)).toHaveLength(1);
  });

  it('refuses repeated keys and accepts an empty checklist', () => {
    expect(checklistIssues([item('floor_mopped'), item('floor_mopped')], 1, templates)[0]?.message).toMatch(/repeats/);
    expect(checklistIssues(undefined, 1, templates)).toEqual([]);
    expect(checklistIssues([], undefined, templates)).toEqual([]);
  });
});

describe('Supabase unavailable → 503 (D-38, Q-38)', () => {
  it('maps a PostgREST response without HTTP status (no answer) to SERVICE_UNAVAILABLE', () => {
    const error = toAppError({ code: '', message: 'TimeoutError: The operation was aborted due to timeout' }, {}, 0);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('unwrap reads the status from the response', () => {
    expect(() => unwrap({ data: null, error: { code: '', message: 'TypeError: fetch failed' }, status: 0 })).toThrow(
      expect.objectContaining({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' }) as Error,
    );
  });

  it('maps PostgREST "database unreachable" codes to 503', () => {
    expect(toAppError({ code: 'PGRST001', message: 'Database client error' })).toMatchObject({ statusCode: 503 });
    expect(toAppError({ code: 'PGRST003', message: 'Timed out acquiring connection' })).toMatchObject({ statusCode: 503 });
  });

  it('keeps an answered but unexpected error a 500', () => {
    expect(toAppError({ code: 'XX000', message: 'internal' }, {}, 500)).toBeInstanceOf(UnexpectedDbError);
  });

  it('recognises time limits and network failures from every client library', () => {
    expect(isUpstreamUnavailable(new DOMException('timeout', 'TimeoutError'))).toBe(true);
    expect(isUpstreamUnavailable(Object.assign(new Error('x'), { name: 'AuthRetryableFetchError' }))).toBe(true);
    expect(isUpstreamUnavailable(Object.assign(new Error('x'), { name: 'StorageUnknownError', originalError: new TypeError('fetch failed') }))).toBe(true);
    expect(isUpstreamUnavailable(new TypeError('fetch failed'))).toBe(true);
    expect(isUpstreamUnavailable(Object.assign(new Error('wrapped'), { cause: new DOMException('t', 'TimeoutError') }))).toBe(true);
  });

  it('does not mistake ordinary errors for an outage', () => {
    expect(isUpstreamUnavailable(new Error('boom'))).toBe(false);
    expect(isUpstreamUnavailable(Object.assign(new Error('x'), { name: 'AuthApiError', status: 400 }))).toBe(false);
    expect(isUpstreamUnavailable(null)).toBe(false);
  });
});
