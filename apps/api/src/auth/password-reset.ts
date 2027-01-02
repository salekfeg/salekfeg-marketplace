import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Injectable,
  Logger,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { AccountStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { emailHtml } from './email-layout.js';
import { PasswordService } from './password.service.js';

const LINK_MINUTES = 30;
const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

// Sends one email through Resend. Without a key it only says so: the link is never logged.
@Injectable()
export class EmailService {
  private readonly logger = new Logger('Email');

  async send(to: string, subject: string, text: string): Promise<void> {
    const key = process.env.RESEND_API_KEY?.trim();
    if (!key) {
      this.logger.warn('RESEND_API_KEY is not set, so no email was sent.');
      return;
    }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        // Resend's test sender. It only delivers to your own Resend account address.
        from:
          process.env.EMAIL_FROM?.trim() || 'Salekfeg <onboarding@resend.dev>',
        to,
        subject,
        text, // for email apps that show plain text
        html: emailHtml(subject, text),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      this.logger.error(
        `Resend refused an email (${response.status}): ${await response.text()}`,
      );
    }
  }
}

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger('PasswordReset');

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly email: EmailService,
  ) {}

  async request(address: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email: address },
      select: { id: true, status: true },
    });
    if (!user || user.status !== AccountStatus.ACTIVE) return;
    // No more than one email every two minutes, so an inbox cannot be flooded.
    const recent = await this.prisma.passwordReset.count({
      where: {
        userId: user.id,
        createdAt: { gt: new Date(Date.now() - 120_000) },
      },
    });
    if (recent > 0) return;
    const token = randomBytes(32).toString('base64url');
    await this.prisma.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
      },
    });
    // After the #, the token is never sent to a web server or written to its logs.
    const link = `${process.env.WEB_ORIGIN ?? 'http://localhost:3000'}/reset-password#${token}`;
    await this.email.send(
      address,
      'Reset your Salekfeg password',
      `Choose a new password here:\n\n${link}\n\nThe link works once, for ${LINK_MINUTES} minutes. If you did not ask for it, ignore this email.`,
    );
  }

  // Not awaited by the caller, so the response time is the same for any address.
  requestInBackground(address: string): void {
    this.request(address).catch((error: unknown) =>
      this.logger.error(
        error instanceof Error ? error.message : 'Reset failed',
      ),
    );
  }

  async reset(token: string, password: string): Promise<void> {
    const tokenHash = hashToken(token);
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.$transaction(async (tx) => {
      // Claimed in one step, so a link cannot be used twice.
      const { count } = await tx.passwordReset.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (count !== 1) {
        throw new BadRequestException(
          'This link has expired or was already used.',
        );
      }
      const row = await tx.passwordReset.findUniqueOrThrow({
        where: { tokenHash },
        select: { userId: true },
      });
      await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash },
      });
      await tx.session.deleteMany({ where: { userId: row.userId } });
      await tx.passwordReset.updateMany({
        where: { userId: row.userId, usedAt: null },
        data: { usedAt: new Date() },
      });
    });
  }
}

class ForgotDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

class ResetDto {
  @IsString()
  @MaxLength(100)
  token!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;
}

@Controller('auth')
export class PasswordResetController {
  constructor(private readonly resets: PasswordResetService) {}

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('forgot-password')
  @HttpCode(204)
  forgot(@Body() dto: ForgotDto) {
    this.resets.requestInBackground(dto.email);
  }

  @Throttle({ default: { limit: 10, ttl: 15 * 60 * 1000 } })
  @Post('reset-password')
  @HttpCode(204)
  reset(@Body() dto: ResetDto) {
    return this.resets.reset(dto.token, dto.password);
  }
}
