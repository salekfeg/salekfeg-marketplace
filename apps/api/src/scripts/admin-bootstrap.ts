import type { AuditService } from '../audit/audit.service.js';
import type { PasswordService } from '../auth/password.service.js';
import { Role } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

// Admins get a longer minimum than customers, because an admin can see and change everything.
export const ADMIN_PASSWORD_MIN_LENGTH = 14;
const PASSWORD_MAX_LENGTH = 128;

export interface AdminInput {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
}

export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}

// Returns a list of problems. An empty list means the input is fine.
export function validateAdminInput(input: AdminInput): string[] {
  const errors: string[] = [];
  const email = normaliseEmail(input.email);

  if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) {
    errors.push('Enter a valid email address.');
  }
  if (input.firstName.trim().length < 1 || input.firstName.trim().length > 100) {
    errors.push('First name must be 1 to 100 characters.');
  }
  if (input.lastName.trim().length < 1 || input.lastName.trim().length > 100) {
    errors.push('Last name must be 1 to 100 characters.');
  }
  if (input.password.length < ADMIN_PASSWORD_MIN_LENGTH) {
    errors.push(
      `The password must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`,
    );
  } else if (input.password.length > PASSWORD_MAX_LENGTH) {
    errors.push(`The password must be at most ${PASSWORD_MAX_LENGTH} characters.`);
  }
  if (input.password.toLowerCase() === email) {
    errors.push('The password must not be the email address.');
  }

  return errors;
}

export interface DatabaseTarget {
  host: string;
  name: string;
  isLocal: boolean;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

// Works out which database we are about to change. It never returns the user name or password.
export function describeDatabaseTarget(databaseUrl: string): DatabaseTarget {
  try {
    const url = new URL(databaseUrl);
    return {
      host: url.hostname,
      name: url.pathname.replace(/^\//, ''),
      isLocal: LOCAL_HOSTS.has(url.hostname),
    };
  } catch {
    // Do not include the text of the failure: it could contain the connection string.
    return { host: 'unknown', name: 'unknown', isLocal: false };
  }
}

// Anything that does not look like local development needs an extra confirmation.
export function needsProductionConfirmation(
  nodeEnv: string | undefined,
  target: DatabaseTarget,
): boolean {
  return nodeEnv === 'production' || !target.isLocal;
}

export class AdminAlreadyExistsError extends Error {
  constructor() {
    super('An account with this email already exists.');
    this.name = 'AdminAlreadyExistsError';
  }
}

// Prisma reports a duplicate value in a unique column with the code P2002.
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

export async function createAdminAccount(
  deps: {
    prisma: PrismaService;
    passwords: PasswordService;
    audit: AuditService;
  },
  input: AdminInput,
): Promise<{ id: string; email: string }> {
  const email = normaliseEmail(input.email);
  const passwordHash = await deps.passwords.hash(input.password);

  try {
    // The account, its role and the audit record are created together, or not at all.
    return await deps.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          emailVerifiedAt: new Date(),
          roles: { create: { role: Role.ADMIN } },
        },
        select: { id: true, email: true },
      });

      await deps.audit.record(
        {
          actorId: null,
          action: 'admin.created',
          targetType: 'user',
          targetId: user.id,
          metadata: { method: 'cli_script' },
        },
        tx,
      );

      return user;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AdminAlreadyExistsError();
    }
    throw error;
  }
}