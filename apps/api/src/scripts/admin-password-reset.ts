import type { AuditService } from '../audit/audit.service.js';
import type { PasswordService } from '../auth/password.service.js';
import { Role } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ADMIN_PASSWORD_MIN_LENGTH, normaliseEmail } from './admin-bootstrap.js';

const PASSWORD_MAX_LENGTH = 128;

// Returns a list of problems. An empty list means the password is fine.
export function validateNewAdminPassword(email: string, password: string): string[] {
  const errors: string[] = [];

  if (password.length < ADMIN_PASSWORD_MIN_LENGTH) {
    errors.push(
      `The password must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`,
    );
  } else if (password.length > PASSWORD_MAX_LENGTH) {
    errors.push(`The password must be at most ${PASSWORD_MAX_LENGTH} characters.`);
  }
  if (password.toLowerCase() === normaliseEmail(email)) {
    errors.push('The password must not be the email address.');
  }

  return errors;
}

export class AdminNotFoundError extends Error {
  constructor() {
    super('No account with this email exists.');
    this.name = 'AdminNotFoundError';
  }
}

export class NotAnAdminError extends Error {
  constructor() {
    super('This account is not an administrator.');
    this.name = 'NotAnAdminError';
  }
}

export async function resetAdminPassword(
  deps: {
    prisma: PrismaService;
    passwords: PasswordService;
    audit: AuditService;
  },
  input: { email: string; password: string },
): Promise<{ id: string; email: string; sessionsEnded: number }> {
  const email = normaliseEmail(input.email);
  const passwordHash = await deps.passwords.hash(input.password);

  // The new password, the ended sessions and the audit record all happen together, or not at all.
  return deps.prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { email },
      select: { id: true, email: true, roles: { select: { role: true } } },
    });
    if (!user) {
      throw new AdminNotFoundError();
    }
    // Only administrators can be reset this way.
    if (!user.roles.some((entry) => entry.role === Role.ADMIN)) {
      throw new NotAnAdminError();
    }

    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    // Everyone logged in with the old password is logged out now.
    const ended = await tx.session.deleteMany({ where: { userId: user.id } });

    await deps.audit.record(
      {
        actorId: null,
        action: 'admin.password_reset',
        targetType: 'user',
        targetId: user.id,
        metadata: { method: 'cli_script', sessionsEnded: ended.count },
      },
      tx,
    );

    return { id: user.id, email: user.email, sessionsEnded: ended.count };
  });
}