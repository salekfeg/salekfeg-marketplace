import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Logger,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { SessionAuthGuard } from './session-auth.guard.js';
import type { AuthenticatedUser } from './sessions.service.js';
import { EmailService } from './password-reset.js';

const LINK_HOURS = 24;
const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger('EmailVerification');

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  async send(address: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email: address },
      select: { id: true, emailVerifiedAt: true },
    });
    if (!user || user.emailVerifiedAt) return;
    // No more than one email every two minutes.
    const recent = await this.prisma.emailVerification.count({
      where: {
        userId: user.id,
        createdAt: { gt: new Date(Date.now() - 120_000) },
      },
    });
    if (recent > 0) return;
    const token = randomBytes(32).toString('base64url');
    await this.prisma.emailVerification.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + LINK_HOURS * 3_600_000),
      },
    });
    const link = `${process.env.WEB_ORIGIN ?? 'http://localhost:3000'}/verify-email#${token}`;
    await this.email.send(
      address,
      'Confirm your email for Salekfeg',
      `Confirm your email address here:\n\n${link}\n\nThe link lasts ${LINK_HOURS} hours. If you did not sign up, ignore this email.`,
    );
  }

  // Sign-up never waits for, or fails because of, an email.
  sendInBackground(address: string): void {
    this.send(address).catch((error: unknown) =>
      this.logger.error(error instanceof Error ? error.message : 'Send failed'),
    );
  }

  async status(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, emailVerifiedAt: true },
    });
    return { email: user?.email, verified: !!user?.emailVerifiedAt };
  }

  async verify(token: string): Promise<void> {
    const tokenHash = hashToken(token);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.emailVerification.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (count !== 1) {
        throw new BadRequestException(
          'This link has expired or was already used.',
        );
      }
      const row = await tx.emailVerification.findUniqueOrThrow({
        where: { tokenHash },
        select: { userId: true },
      });
      await tx.user.update({
        where: { id: row.userId },
        data: { emailVerifiedAt: new Date() },
      });
    });
  }
}

class VerifyDto {
  @IsString()
  @MaxLength(100)
  token!: string;
}

@Controller('auth')
export class EmailVerificationController {
  constructor(private readonly verification: EmailVerificationService) {}

  @Throttle({ default: { limit: 10, ttl: 15 * 60 * 1000 } })
  @Post('verify-email')
  @HttpCode(204)
  verify(@Body() dto: VerifyDto) {
    return this.verification.verify(dto.token);
  }

  @Get('email-status')
  @UseGuards(SessionAuthGuard)
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.verification.status(user.id);
  }

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('resend-verification')
  @HttpCode(204)
  @UseGuards(SessionAuthGuard)
  async resend(@CurrentUser() user: AuthenticatedUser) {
    const { email } = await this.verification.status(user.id);
    if (email) this.verification.sendInBackground(email);
  }
}
