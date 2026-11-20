import 'dotenv/config';
import { AuditService } from '../audit/audit.service.js';
import { PasswordService } from '../auth/password.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ADMIN_PASSWORD_MIN_LENGTH,
  AdminAlreadyExistsError,
  createAdminAccount,
  describeDatabaseTarget,
  needsProductionConfirmation,
  validateAdminInput,
} from './admin-bootstrap.js';

// Creates the first administrator. Run it on your own machine, in a terminal.
// The password is typed hidden. It never appears on screen or in your shell history.

class CancelledError extends Error {}

// Reads one line from the keyboard. With hidden set, nothing is echoed.
function ask(question: string, hidden: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';

    const finish = () => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
    };

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          finish();
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          // Ctrl + C
          finish();
          reject(new CancelledError());
          return;
        }
        if (char === '\u007f' || char === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            if (!hidden) process.stdout.write('\b \b');
          }
          continue;
        }
        if (char >= ' ') {
          value += char;
          if (!hidden) process.stdout.write(char);
        }
      }
    };

    stdin.on('data', onData);
  });
}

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
  const email = await ask('Admin email: ', false);
  const firstName = await ask('First name: ', false);
  const lastName = await ask('Last name: ', false);
  const password = await ask(
    `Password (at least ${ADMIN_PASSWORD_MIN_LENGTH} characters, typed hidden): `,
    true,
  );
  const again = await ask('Type the password again: ', true);

  if (password !== again) {
    console.error('The passwords do not match. Nothing was changed.');
    return 1;
  }

  const problems = validateAdminInput({ email, firstName, lastName, password });
  if (problems.length > 0) {
    for (const problem of problems) console.error(`- ${problem}`);
    console.error('Nothing was changed.');
    return 1;
  }

  console.log('');
  console.log(`About to create an administrator: ${email.trim().toLowerCase()}`);
  const answer = await ask('Type "yes" to create it: ', false);
  if (answer.trim() !== 'yes') {
    console.error('Not confirmed. Nothing was changed.');
    return 1;
  }

  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const user = await createAdminAccount(
      {
        prisma,
        passwords: new PasswordService(),
        audit: new AuditService(prisma),
      },
      { email, firstName, lastName, password },
    );
    console.log('');
    console.log('Administrator created.');
    console.log(`  Email: ${user.email}`);
    console.log(`  Id:    ${user.id}`);
    return 0;
  } catch (error) {
    if (error instanceof AdminAlreadyExistsError) {
      console.error('An account with this email already exists. Nothing was changed.');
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
        'If "Administrator created." did not appear, nothing was changed.',
    );
    return 1;
  }
}

process.exitCode = await run();