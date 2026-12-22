import type { CreateStaffBody, StaffItem, StaffQuery, UpdateStaffBody } from '@cpm/shared';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import type { AuthAdmin } from '../../lib/auth-admin.js';
import { AppError } from '../../lib/app-error.js';
import { unwrap } from '../../lib/db-errors.js';
import type { Db } from '../../lib/supabase.js';

const staffRowSchema = z.object({ id: z.string(), name: z.string(), email: z.string(), is_active: z.boolean() });

function toItem(row: z.infer<typeof staffRowSchema>): StaffItem {
  return { id: row.id, name: row.name, email: row.email, isActive: row.is_active };
}

/**
 * Staff directory and management (D-50). Data goes through the caller's client (RLS + SECURITY
 * DEFINER functions that re-check is_admin and write the audit entries). Only the Auth user itself
 * (create, ban/unban) goes through `authAdmin`.
 */
export class StaffService {
  constructor(
    private readonly authAdmin: AuthAdmin,
    private readonly log: FastifyBaseLogger,
  ) {}

  async list(db: Db, query: StaffQuery): Promise<{ items: StaffItem[] }> {
    const data = unwrap(
      await db.rpc('list_staff', {
        ...(query.search ? { p_search: query.search } : {}),
        p_include_inactive: query.includeInactive,
      }),
    );
    return { items: z.array(staffRowSchema).parse(data).map(toItem) };
  }

  async create(db: Db, input: CreateStaffBody): Promise<StaffItem> {
    if (!this.authAdmin.isConfigured) throw AppError.of('STAFF_ADMIN_UNAVAILABLE');
    const userId = await this.authAdmin.createUser(input);
    try {
      const data = unwrap(await db.rpc('record_staff_created', { p_id: userId }));
      this.log.info({ staffId: userId }, 'staff created');
      return toItem(staffRowSchema.parse(data));
    } catch (error: unknown) {
      // No audit entry, no user: undo the Auth user so the system never has an unaudited account.
      this.log.error({ err: error, staffId: userId }, 'staff audit failed; removing the new auth user');
      await this.authAdmin.deleteUser(userId).catch((cleanupError: unknown) => {
        this.log.error({ err: cleanupError, staffId: userId }, 'could not remove the new auth user');
      });
      throw error;
    }
  }

  async update(db: Db, id: string, input: UpdateStaffBody): Promise<StaffItem> {
    if (!this.authAdmin.isConfigured) throw AppError.of('STAFF_ADMIN_UNAVAILABLE');
    // The database first: it checks admin, 404, self/admin target (403) and writes the audit entry.
    // Then the ban. If the ban fails the call answers an error and can be retried safely: the
    // database update is a no-op the second time and the ban is applied again.
    const data = unwrap(
      await db.rpc('update_staff', {
        p_id: id,
        ...(input.name !== undefined ? { p_name: input.name } : {}),
        ...(input.isActive !== undefined ? { p_is_active: input.isActive } : {}),
      }),
    );
    const item = toItem(staffRowSchema.parse(data));
    if (input.isActive !== undefined) {
      await this.authAdmin.setBanned(id, !input.isActive);
      this.log.info({ staffId: id, isActive: input.isActive }, 'staff active flag changed');
    }
    return item;
  }
}
