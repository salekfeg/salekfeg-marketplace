import { SetMetadata } from '@nestjs/common';
import type { Role } from '../generated/prisma/client.js';

export const ROLES_METADATA_KEY = 'allowedRoles';

// Marks a route with the roles that may use it. Always pair it with
// @UseGuards(SessionAuthGuard, RolesGuard), in that order.
export const Roles = (...roles: Role[]) =>
  SetMetadata(ROLES_METADATA_KEY, roles);
