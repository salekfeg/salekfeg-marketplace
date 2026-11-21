import 'dotenv/config';
import { AuditService } from '../audit/audit.service.js';
import { PasswordService } from '../auth/password.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ADMIN_PASSWORD_MIN_LENGTH,
  describeDatabaseTarget,
  needsProductionConfirmation,
} from './admin-bootstrap.js';
import {
  AdminNotFoundError,
  NotAnAdminError,
  resetAdminPassword,
  validateNewAdminPassword,
} from './admin-password-reset.js';
import { CancelledError, ask } from './prompt.js';

// Resets an administrator's password. Run it on your own machine, in a terminal.
// The password is typed hidden. It never appears on screen or in your shell history.

async function main(): Promise<number> {
  if (!process.stdin.isTTY) {
    console.error('This script must be run in an interactive terminal.');
    return 1;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL is not set. Check apps/api/.env.');
    return 1;
  }

  const target = describeDatabaseTarget(databaseUrl);
  console.log(`Database: ${target.name} on ${target.host}`);
  console.log(`NODE_ENV: ${process.env.NODE_ENV ?? '(not set)'}`);

  // The extra confirmation comes first, before anything else is asked.
  if (needsProductionConfirmation(process.env.NODE_ENV, target)) {
    console.log('');
    console.log('WARNING: this does not look like local development.');
    const typed = await ask(
      `Type the database host (${target.host}) to continue: `,
      false,
    );
    if (typed.trim() !== target.host) {
      console.error('Not confirmed. Nothing was changed.');
      return 1;
    }
  }

  console.log('');
  const email = await ask('Administrator email: ', false);
  const password = await ask(
    `New password (at least ${ADMIN_PASSWORD_MIN_LENGTH} characters, typed hidden): `,
    true,
  );
  const again = await ask('Type the new password again: ', true);

  if (password !== again) {
    console.error('The passwords do not match. Nothing was changed.');
    return 1;
  }

  const problems = validateNewAdminPassword(email, password);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`- ${problem}`);
    console.error('Nothing was changed.');
    return 1;
  }

  console.log('');
  console.log(`About to reset the password for: ${email.trim().toLowerCase()}`);
  console.log('Every session for this account will be ended.');
  const answer = await ask('Type "yes" to continue: ', false);
  if (answer.trim() !== 'yes') {
    console.error('Not confirmed. Nothing was changed.');
    return 1;
  }

  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const result = await resetAdminPassword(
      {
        prisma,
        passwords: new PasswordService(),
        audit: new AuditService(prisma),
      },
      { email, password },
    );
    console.log('');
    console.log('Password reset.');
    console.log(`  Email:          ${result.email}`);
    console.log(`  Sessions ended: ${result.sessionsEnded}`);
    return 0;
  } catch (error) {
    if (error instanceof AdminNotFoundError || error instanceof NotAnAdminError) {
      console.error(`${error.message} Nothing was changed.`);
      return 1;
    }
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

async function run(): Promise<number> {
  try {
    return await main();
  } catch (error) {
    if (error instanceof CancelledError) {
      console.error('Cancelled. Nothing was changed.');
      return 1;
    }
    // Only the kind of error is shown. Details could include connection information.
    console.error(
      `Something went wrong (${error instanceof Error ? error.name : 'Error'}). ` +
        'If "Password reset." did not appear, nothing was changed.',
    );
    return 1;
  }
}

process.exitCode = await run();