import type { MyRoomsResponse } from '@cpm/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { makeItem } from '@/features/sync/test-helpers';
import { ApiError } from '@/lib/api/api-error';
import { useNetworkStore, useQueueStore, useSessionStore } from '@/lib/stores';
import { Providers } from '@/test-utils';
import { RoomsCache } from './rooms-cache';
import { MemoryKeyValueStore } from '@/features/sync/memory-stores';
import { RoomsScreen } from './RoomsScreen';

jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: jest.fn(), push: jest.fn() }), useIsFocused: () => true }));

const USER = { id: 'a0000000-0000-4000-8000-000000000011', email: 's@example.test', name: 'Layla Hassan', role: 'staff' as const };

function rooms(items: MyRoomsResponse['items']): MyRoomsResponse {
  return { date: '2026-12-20', timezone: 'Africa/Cairo', checklistVersion: 1, checklistTemplate: [], items };
}

function item(name: string, status: MyRoomsResponse['items'][number]['status'], id = name): MyRoomsResponse['items'][number] {
  return {
    scheduleId: `00000000-0000-4000-8000-${String(name.length).padStart(4, '0')}${name.replace(/\D/g, '').padStart(8, '0')}`,
    room: { id, name, floor: Number(name.replace(/\D/g, '').slice(0, 1)) || 1 },
    windowStart: '08:00',
    windowEnd: '09:00',
    status,
    completedScan: null,
    qrTokenHash: 'a'.repeat(64),
  };
}

function renderRooms(myRooms: jest.Mock) {
  const services = {
    endpoints: { myRooms } as never,
    roomsCache: new RoomsCache(new MemoryKeyValueStore()),
    engine: { run: jest.fn(() => Promise.resolve()) } as never,
  };
  return render(
    <Providers services={services}>
      <RoomsScreen />
    </Providers>,
  );
}

describe('RoomsScreen', () => {
  beforeEach(() => {
    useSessionStore.setState({ status: 'signedIn', user: USER, notice: null });
    useQueueStore.setState({ items: [] });
    useNetworkStore.setState({ online: true });
  });

  it('greets the staff member and lists the rooms, overdue first', async () => {
    await renderRooms(jest.fn().mockResolvedValue(rooms([item('Room 101', 'done'), item('Room 102', 'overdue')])));
    expect(await screen.findByText('Room 102')).toBeTruthy();
    expect(screen.getByText(/Layla/)).toBeTruthy();
    const names = screen.getAllByText(/^Room 10/).map((node) => node.props.children as string);
    expect(names).toEqual(['Room 102', 'Room 101']);
  });

  it('shows the empty state when nothing is scheduled today', async () => {
    await renderRooms(jest.fn().mockResolvedValue(rooms([])));
    expect(await screen.findByText('No rooms scheduled for you today')).toBeTruthy();
  });

  it('shows an error with a retry when the list can\'t be loaded', async () => {
    const myRooms = jest.fn().mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    await renderRooms(myRooms);
    expect(await screen.findByText("Couldn't load your rooms")).toBeTruthy();
    myRooms.mockResolvedValue(rooms([item('Room 201', 'due')]));
    await fireEvent.press(screen.getByTestId('retry'));
    expect(await screen.findByText('Room 201')).toBeTruthy();
  });

  it('filters by status and offers to clear filters when nothing matches', async () => {
    await renderRooms(jest.fn().mockResolvedValue(rooms([item('Room 101', 'due')])));
    await screen.findByText('Room 101');
    await fireEvent.press(screen.getByTestId('status-done'));
    expect(await screen.findByText('No rooms match your filters')).toBeTruthy();
    await fireEvent.press(screen.getByText('Clear filters'));
    expect(await screen.findByText('Room 101')).toBeTruthy();
  });

  it('shows "Pending sync" for a room scanned offline, and the offline banner', async () => {
    useNetworkStore.setState({ online: false });
    // 06:30Z = 08:30 in Cairo, inside the 08:00–09:00 window.
    useQueueStore.setState({ items: [makeItem({ roomIdHint: 'room-a', status: 'pending', scannedAt: '2026-12-20T06:30:00.000Z' })] });
    await renderRooms(jest.fn().mockResolvedValue(rooms([item('Room 101', 'due', 'room-a')])));
    expect(await screen.findByText('Pending sync')).toBeTruthy();
    expect(screen.getByText("You're offline")).toBeTruthy();
  });

  it('a late unsent scan (outside the window, D-19) leaves an overdue room overdue', async () => {
    // 11:56Z = 13:56 in Cairo, after the 08:00–09:00 window.
    useQueueStore.setState({ items: [makeItem({ roomIdHint: 'room-a', status: 'pending', scannedAt: '2026-12-20T11:56:00.000Z' })] });
    await renderRooms(jest.fn().mockResolvedValue(rooms([item('Room 101', 'overdue', 'room-a')])));
    expect(await screen.findAllByText('Overdue')).not.toHaveLength(0);
    expect(screen.queryByText('Pending sync')).toBeNull();
  });

  it('shows the room priority chip and the photo when the API sends them (D-44), the icon tile otherwise', async () => {
    const withPhoto = item('Room 301', 'due');
    withPhoto.room = { ...withPhoto.room, priority: 'high', photoUrl: 'https://storage.test/signed/r301.jpg' };
    await renderRooms(jest.fn().mockResolvedValue(rooms([withPhoto, item('Room 302', 'due')])));
    expect(await screen.findByText('High')).toBeTruthy();
    expect(screen.getAllByLabelText('Room photo')).toHaveLength(1);
    expect(screen.getAllByText('Due: 8:00 – 9:00 AM')).toHaveLength(2);
  });
});
