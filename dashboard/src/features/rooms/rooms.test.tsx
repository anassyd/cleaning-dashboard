import type * as ApiModuleNs from '../../lib/api';
type ApiModule = typeof ApiModuleNs;
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api/errors';
import { room } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { RoomsPage } from './RoomsPage';

const mocks = vi.hoisted(() => ({ list: vi.fn(), all: vi.fn(), create: vi.fn(), update: vi.fn() }));

vi.mock('../../lib/supabase', () => ({ supabase: { auth: {} } }));
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<ApiModule>()),
  api: { rooms: { list: mocks.list, all: mocks.all, create: mocks.create, update: mocks.update } },
}));

const page = (items: ReturnType<typeof room>[]) => ({ items, page: 1, pageSize: 20, total: items.length });

beforeEach(() => {
  mocks.all.mockResolvedValue([room()]);
});

describe('rooms list states', () => {
  it('shows a skeleton while loading', () => {
    mocks.list.mockReturnValue(new Promise(() => undefined));
    renderWithProviders(<RoomsPage />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });

  it('shows the rooms', async () => {
    mocks.list.mockResolvedValue(page([room({ priority: 'high' }), room({ id: '44444444-4444-4444-8444-444444444444', name: 'Room 202', floor: 2, isActive: false, priority: 'low' })]));
    renderWithProviders(<RoomsPage />);
    const table = await screen.findByRole('table', { name: 'Rooms' });
    expect(within(table).getByText('Room 101')).toBeTruthy();
    expect(within(table).getByText('Room 202')).toBeTruthy();
    expect(within(table).getByText('Inactive')).toBeTruthy();
    expect(within(table).getByText('High')).toBeTruthy();
    expect(within(table).getByText('Low')).toBeTruthy();
  });

  it('shows an empty state with a create action', async () => {
    mocks.list.mockResolvedValue(page([]));
    renderWithProviders(<RoomsPage />);
    expect(await screen.findByText('No rooms yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create your first room' })).toBeTruthy();
  });

  it('shows an error with a working retry', async () => {
    mocks.list.mockRejectedValueOnce(new ApiError({ statusCode: 503, message: 'The service is temporarily unavailable.', code: 'SERVICE_UNAVAILABLE', requestId: 'req-9' }));
    renderWithProviders(<RoomsPage />);
    expect(await screen.findByText("Couldn't load the rooms")).toBeTruthy();
    expect(screen.getByText('Ref: req-9')).toBeTruthy();
    mocks.list.mockResolvedValueOnce(page([room()]));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'Rooms' })).toBeTruthy();
  });
});

describe('room mutations', () => {
  it('creates a room and shows a success toast', async () => {
    mocks.list.mockResolvedValue(page([]));
    mocks.create.mockResolvedValue(room({ name: 'Room 303', floor: 3 }));
    renderWithProviders(<RoomsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create your first room' }));
    const dialog = await screen.findByRole('dialog', { name: 'New room' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Room 303' } });
    fireEvent.change(within(dialog).getByLabelText('Floor'), { target: { value: '3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create room' }));
    expect(await screen.findByText('Room 303 created')).toBeTruthy();
    expect(mocks.create).toHaveBeenCalledWith({ name: 'Room 303', floor: 3, isActive: true, priority: 'medium' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New room' })).toBeNull();
    });
  });

  it('validates the form before calling the API', async () => {
    mocks.list.mockResolvedValue(page([]));
    renderWithProviders(<RoomsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'New room' }));
    const dialog = await screen.findByRole('dialog', { name: 'New room' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create room' }));
    expect(await within(dialog).findByText('Enter a name of 1–100 characters.')).toBeTruthy();
    expect(within(dialog).getByText('Enter a whole floor number between -5 and 200.')).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('shows ROOM_NAME_TAKEN on the name field and an error toast', async () => {
    mocks.list.mockResolvedValue(page([]));
    mocks.create.mockRejectedValue(new ApiError({ statusCode: 409, message: 'A room with this name already exists on this floor.', code: 'ROOM_NAME_TAKEN' }));
    renderWithProviders(<RoomsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'New room' }));
    const dialog = await screen.findByRole('dialog', { name: 'New room' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Room 101' } });
    fireEvent.change(within(dialog).getByLabelText('Floor'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create room' }));
    expect(await screen.findByText('Could not create the room')).toBeTruthy();
    expect(within(dialog).getByRole('alert').textContent).toBe('A room with this name already exists on this floor.');
  });

  it('regenerates a QR after confirmation and toasts', async () => {
    mocks.list.mockResolvedValue(page([room()]));
    mocks.update.mockResolvedValue(room({ qrPayload: 'cpm:v1:tok_new_0123456789abcdefghij' }));
    renderWithProviders(<RoomsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerate the QR code of Room 101' }));
    const dialog = await screen.findByRole('dialog', { name: 'Regenerate the QR code of Room 101?' });
    expect(within(dialog).getByText(/Printed codes for this room stop working immediately/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Regenerate QR' }));
    expect(await screen.findByText('New QR code for Room 101')).toBeTruthy();
    expect(mocks.update).toHaveBeenCalledWith(room().id, { regenerateQr: true });
  });
});
