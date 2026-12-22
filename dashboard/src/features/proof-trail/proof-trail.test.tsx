import type * as ApiModuleNs from '../../lib/api';
type ApiModule = typeof ApiModuleNs;
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROOM_ID, STAFF_ID, room } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { ProofTrailPage } from './ProofTrailPage';

const mocks = vi.hoisted(() => ({
  scans: vi.fn(),
  audit: vi.fn(),
  overdue: vi.fn(),
  verify: vi.fn(),
  proof: vi.fn(),
  rooms: vi.fn(),
  staff: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: { auth: {} } }));
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<ApiModule>()),
  api: {
    scans: { list: mocks.scans },
    audit: { list: mocks.audit, verify: mocks.verify },
    reports: { overdue: mocks.overdue, proof: mocks.proof },
    rooms: { all: mocks.rooms },
    staff: { list: mocks.staff },
  },
}));

const scan = {
  id: '55555555-5555-4555-8555-555555555555',
  room: { id: ROOM_ID, name: 'Room 101', floor: 1 },
  user: { id: STAFF_ID, name: 'Sara A.' },
  scannedAt: '2026-12-20T07:10:00.000Z',
  syncedAt: '2026-12-20T07:55:00.000Z',
  clockSuspicious: false,
  checklist: [
    { key: 'floor', label: 'Floor mopped', checked: true },
    { key: 'bins', label: 'Bins emptied', checked: false },
  ],
  checklistVersion: 1,
  photoUrl: null,
  withinWindow: true,
};

beforeEach(() => {
  mocks.rooms.mockResolvedValue([room()]);
  mocks.staff.mockResolvedValue({ items: [{ id: STAFF_ID, name: 'Sara A.', email: 'sara@test' }] });
  mocks.scans.mockResolvedValue({ items: [scan], page: 1, pageSize: 20, total: 1 });
  mocks.audit.mockResolvedValue({ items: [], page: 1, pageSize: 25, total: 0 });
  mocks.overdue.mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0 });
});

describe('proof trail', () => {
  it('lists scans with the offline badge and checklist count', async () => {
    renderWithProviders(<ProofTrailPage />);
    expect(await screen.findByText('offline +45m')).toBeTruthy();
    expect(screen.getByText('1/2')).toBeTruthy();
  });

  it('syncs filters to the URL and passes them to the API', async () => {
    renderWithProviders(<ProofTrailPage />, { route: '/proof-trail' });
    await screen.findByText('offline +45m');
    // Room and Period are styled listboxes: open the combobox, then pick the option.
    fireEvent.click(screen.getByRole('combobox', { name: 'Room' }));
    fireEvent.click(await screen.findByRole('option', { name: /Room 101/ }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-10' } });
    await waitFor(() => {
      expect(mocks.scans).toHaveBeenLastCalledWith(expect.objectContaining({ roomId: ROOM_ID, from: '2026-12-01', to: '2026-12-10', page: 1 }));
    });
    const location = screen.getByTestId('location').textContent;
    expect(location).toContain(`roomId=${ROOM_ID}`);
    expect(location).toContain('preset=custom');
    expect(location).toContain('from=2026-12-01');
  });

  it('reads filters from the URL and blocks a period over 93 days', async () => {
    renderWithProviders(<ProofTrailPage />, { route: '/proof-trail?tab=overdue&preset=custom&from=2026-01-01&to=2026-12-01' });
    expect(await screen.findByText('Choose a period of at most 93 days.')).toBeTruthy();
    expect(mocks.overdue).not.toHaveBeenCalled();
  });

  it('requires a room before exporting', async () => {
    renderWithProviders(<ProofTrailPage />);
    await screen.findByText('offline +45m');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Export PDF' }).disabled).toBe(true);
    expect(screen.getByText('Choose a room to export its proof.')).toBeTruthy();
  });

  it('verifies the chain and shows the result', async () => {
    mocks.verify.mockResolvedValue({
      valid: true,
      checkedEntries: 1245,
      headId: 1245,
      headHash: 'a3f9c0ffee00112233445566',
      firstInvalidId: null,
      reason: null,
      verifiedAt: '2026-12-24T08:00:00.000Z',
    });
    renderWithProviders(<ProofTrailPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Verify chain' }));
    expect(await screen.findByText(/Chain intact — 1,245 entries verified/)).toBeTruthy();
    expect(await screen.findByText('Audit chain verified')).toBeTruthy();
  });

  it('shows a broken chain', async () => {
    mocks.verify.mockResolvedValue({
      valid: false,
      checkedEntries: 812,
      headId: 1245,
      headHash: 'a3f9',
      firstInvalidId: 812,
      reason: 'HASH_MISMATCH',
      verifiedAt: '2026-12-24T08:00:00.000Z',
    });
    renderWithProviders(<ProofTrailPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Verify chain' }));
    expect(await screen.findByText(/Chain broken at entry #812/)).toBeTruthy();
  });
});
