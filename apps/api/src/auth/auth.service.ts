import { Injectable } from '@nestjs/common';
import { Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import type { RegisterDto } from './register.dto.js';

// The same reply is sent whether the email is new or already registered,
// so the form cannot be used to find out who has an account.
export const REGISTRATION_MESSAGE =
  'Thanks. If this email can be registered, your registration has been received.';

// Prisma reports a duplicate value in a unique column with the code P2002.
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async register(dto: RegisterDto): Promise<{ message: string }> {
    // Hash first, so new and existing emails take a similar amount of time.
    const passwordHash = await this.passwords.hash(dto.password);

    try {
      // One call creates the user and the role together, in a single transaction.
      await this.prisma.user.create({
        data: {
          email: dto.email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone ?? null,
          roles: { create: { role: Role.CUSTOMER } },
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      // Email already registered: do nothing and send the same reply.
    }

    return { message: REGISTRATION_MESSAGE };
  }
}
