import { roomAdminSchema, roomDetailSchema, roomPrioritySchema, type RoomAdmin, type RoomPriority } from '@cpm/shared';
import type { z } from 'zod';

/** Rooms as the dashboard reads them: the admin shape with priority and photo (D-44). */
export const dashboardRoomSchema = roomAdminSchema;
export type DashboardRoom = RoomAdmin;

export const dashboardRoomDetailSchema = roomDetailSchema;
export type DashboardRoomDetail = z.infer<typeof roomDetailSchema>;

export const ROOM_PRIORITIES = roomPrioritySchema.options;
export type { RoomPriority };
