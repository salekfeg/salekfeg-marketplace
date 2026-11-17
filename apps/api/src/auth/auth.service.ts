import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Role } from '../generated/prisma/client.js';
import { AccountStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginDto } from './login.dto.js';
import { PasswordService } from './password.service.js';
import type { RegisterDto } from './register.dto.js';
import {
  SessionsService,
  type AuthenticatedUser,
  type SessionContext,
} from './sessions.service.js';

// The same reply is sent whether the email is new or already registered,
// so the form cannot be used to find out who has an account.
export const REGISTRATION_MESSAGE =
  'Thanks. If this email can be registered, your registration has been received.';

// The one and only message for every kind of failed login.
export const INVALID_LOGIN_MESSAGE = 'Invalid email or password';

export interface LoginResult {
  token: string;
  expiresAt: Date;
  user: AuthenticatedUser;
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

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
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

  async login(
    dto: LoginDto,
    context: SessionContext = {},
  ): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { roles: true },
    });

    // Unknown email: still do a full password check against a throwaway hash,
    // so the response time does not reveal which emails have accounts.
    const hashToCheck = user ? user.passwordHash : await this.getDummyHash();
    const passwordMatches = await this.passwords.verify(
      hashToCheck,
      dto.password,
    );

    if (!user || !passwordMatches || user.status !== AccountStatus.ACTIVE) {
      throw new UnauthorizedException(INVALID_LOGIN_MESSAGE);
    }

    const { token, expiresAt } = await this.sessions.create(user.id, context);

    // Only safe fields leave this method. The password hash is never included.
    return {
      token,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        roles: user.roles.map((userRole) => userRole.role),
      },
    };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.passwords.hash(randomBytes(16).toString('hex'));
    return this.dummyHash;
  }
}
