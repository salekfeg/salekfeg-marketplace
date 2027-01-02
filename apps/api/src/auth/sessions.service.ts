import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { AccountStatus, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const SESSION_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const LAST_USED_UPDATE_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

export interface SessionContext {
  userAgent?: string;
  ipAddress?: string;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: Role[];
}

export interface ValidatedSession {
  twoFactorVerified: boolean;
  twoFactorPending: boolean;
  sessionId: string;
  user: AuthenticatedUser;
}

// What a person may see about their own sessions. The token hash is never included.
export interface SessionSummary {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
}

// Only this hash is stored. The token itself exists only in the user's cookie or header.
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    context: SessionContext = {},
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);

    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        userAgent: context.userAgent?.slice(0, 255) ?? null,
        ipAddress: context.ipAddress?.slice(0, 64) ?? null,
        expiresAt,
      },
    });

    return { token, expiresAt };
  }

  async validate(token: string): Promise<ValidatedSession | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { roles: true } } },
    });

    if (!session) {
      return null;
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }

    if (session.user.status !== AccountStatus.ACTIVE) {
      return null;
    }

    if (Date.now() - session.lastUsedAt.getTime() > LAST_USED_UPDATE_INTERVAL_MS) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastUsedAt: new Date() },
      });
    }

    // Only safe fields leave this method. The password hash is never included.
    return {
      sessionId: session.id,
      twoFactorVerified: session.twoFactorAt !== null,
      // Turned on, but this sign-in has not entered a code yet.
      twoFactorPending: !!session.user.totpEnabledAt && !session.twoFactorAt,
      user: {
        id: session.user.id,
        email: session.user.email,
        firstName: session.user.firstName,
        lastName: session.user.lastName,
        roles: session.user.roles.map((userRole) => userRole.role),
      },
    };
  }

  // Lists one user's own active sessions. "select" keeps the token hash out.
  listForUser(userId: string): Promise<SessionSummary[]> {
    return this.prisma.session.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
      },
      orderBy: { lastUsedAt: 'desc' },
    });
  }

  // Ends one session, but only if it belongs to this user. The ownership check is
  // part of the database query itself, so it cannot be forgotten or bypassed.
  async revokeOwned(userId: string, sessionId: string): Promise<boolean> {
    const result = await this.prisma.session.deleteMany({
      where: { id: sessionId, userId },
    });
    return result.count > 0;
  }

  async revoke(token: string): Promise<void> {
    await this.prisma.session.deleteMany({
      where: { tokenHash: hashToken(token) },
    });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { userId } });
  }
}