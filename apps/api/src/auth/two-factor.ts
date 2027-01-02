import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { SessionAuthGuard } from './session-auth.guard.js';
import type { AuthenticatedUser } from './sessions.service.js';
import { EmailService } from './password-reset.js';
import { base32, matchingStep, seal, unseal } from './totp.js';

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
type Signed = { sessionId: string };

// A second step for administrators, who can move money.
@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  async status(user: AuthenticatedUser, sessionId: string) {
    const [account, session] = await Promise.all([
      this.find(user),
      this.prisma.session.findUnique({ where: { id: sessionId } }),
    ]);
    return {
      enabled: !!account.totpEnabledAt,
      verified: !!account.totpEnabledAt && !!session?.twoFactorAt,
    };
  }

  // Makes a new secret. It counts only once a code from it has been entered.
  async setup(user: AuthenticatedUser) {
    const account = await this.find(user);
    if (account.totpEnabledAt) {
      throw new ConflictException('Two-step sign-in is already on.');
    }
    const secret = randomBytes(20);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { totpSecret: seal(secret) },
    });
    const text = base32(secret);
    const label = encodeURIComponent(`Salekfeg:${user.email}`);
    return {
      secret: text,
      uri: `otpauth://totp/${label}?secret=${text}&issuer=Salekfeg`,
    };
  }

  async enable(user: AuthenticatedUser, sessionId: string, code: string) {
    const account = await this.find(user);
    const step =
      account.totpSecret && matchingStep(unseal(account.totpSecret), code);
    if (account.totpEnabledAt || typeof step !== 'number') {
      throw new BadRequestException(
        'That code is not right. Try the newest one.',
      );
    }
    // Shown once. Only their hashes are kept.
    const backupCodes = Array.from({ length: 8 }, () =>
      randomBytes(5).toString('hex'),
    );
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        totpEnabledAt: new Date(),
        totpLastStep: step,
        backupCodeHashes: backupCodes.map(hash),
      },
    });
    await this.pass(sessionId);
    await this.record(user.id, 'admin.two_factor_enabled');
    await this.email
      .send(
        user.email,
        'Two-step sign-in is now on',
        'Two-step sign-in was turned on for your Salekfeg account. If this was not you, reset your password and contact support at once.',
      )
      .catch(() => {});
    return { backupCodes };
  }

  async verify(user: AuthenticatedUser, sessionId: string, input: string) {
    const account = await this.find(user);
    if (!account.totpEnabledAt || !account.totpSecret) {
      throw new BadRequestException('Set up two-step sign-in first.');
    }
    const code = input.replace(/\s/g, '').toLowerCase();
    let accepted = false;
    const step = matchingStep(unseal(account.totpSecret), code);
    if (step !== undefined && step > (account.totpLastStep ?? 0)) {
      // Claimed in one step, so the same code cannot be used twice.
      const { count } = await this.prisma.user.updateMany({
        where: { id: user.id, totpLastStep: account.totpLastStep },
        data: { totpLastStep: step },
      });
      accepted = count === 1;
    } else if (account.backupCodeHashes.includes(hash(code))) {
      const { count } = await this.prisma.user.updateMany({
        where: { id: user.id, backupCodeHashes: { has: hash(code) } },
        data: {
          backupCodeHashes: account.backupCodeHashes.filter(
            (h) => h !== hash(code),
          ),
        },
      });
      accepted = count === 1;
      if (accepted) await this.record(user.id, 'admin.backup_code_used');
    }
    if (!accepted) {
      await this.record(user.id, 'admin.two_factor_failed');
      throw new BadRequestException(
        'That code is not right. Try the newest one.',
      );
    }
    await this.pass(sessionId);
  }

  // For a new phone. A current code or a backup code proves it is really them.
  async remove(
    user: AuthenticatedUser,
    sessionId: string,
    code: string,
    forNewDevice: boolean,
  ) {
    if (!forNewDevice && user.roles.includes('ADMIN')) {
      throw new ForbiddenException(
        'Administrators cannot turn two-step sign-in off.',
      );
    }
    await this.verify(user, sessionId, code);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        totpSecret: null,
        totpEnabledAt: null,
        totpLastStep: null,
        backupCodeHashes: [],
      },
    });
    // An admin is locked out of admin actions until the new device is set up.
    await this.prisma.session.updateMany({
      where: { userId: user.id },
      data: { twoFactorAt: null },
    });
    await this.record(
      user.id,
      forNewDevice ? 'user.two_factor_reset' : 'user.two_factor_disabled',
    );
    await this.email
      .send(
        user.email,
        'Your two-step sign-in changed',
        'Two-step sign-in was removed from your Salekfeg account, to turn it off or to set up a new device. If this was not you, reset your password at once.',
      )
      .catch(() => {});
  }

  private async find(user: AuthenticatedUser) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        totpSecret: true,
        totpEnabledAt: true,
        totpLastStep: true,
        backupCodeHashes: true,
      },
    });
  }

  private async pass(sessionId: string) {
    await this.prisma.session.update({
      where: { id: sessionId },
      data: { twoFactorAt: new Date() },
    });
  }

  private record(userId: string, action: string) {
    return this.audit.record({
      actorId: userId,
      action,
      targetType: 'user',
      targetId: userId,
      metadata: {},
    });
  }
}

class CodeDto {
  @IsString()
  @MaxLength(20)
  code!: string;
}

@Controller('auth/two-factor')
@UseGuards(SessionAuthGuard)
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Get()
  status(@CurrentUser() user: AuthenticatedUser, @Req() req: Signed) {
    return this.twoFactor.status(user, req.sessionId);
  }

  @Throttle({ default: { limit: 10, ttl: 15 * 60 * 1000 } })
  @Post('setup')
  @HttpCode(200)
  setup(@CurrentUser() user: AuthenticatedUser) {
    return this.twoFactor.setup(user);
  }

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('enable')
  @HttpCode(200)
  enable(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Signed,
    @Body() dto: CodeDto,
  ) {
    return this.twoFactor.enable(user, req.sessionId, dto.code.trim());
  }

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('verify')
  @HttpCode(204)
  verify(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Signed,
    @Body() dto: CodeDto,
  ) {
    return this.twoFactor.verify(user, req.sessionId, dto.code);
  }

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('reset')
  @HttpCode(204)
  reset(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Signed,
    @Body() dto: CodeDto,
  ) {
    return this.twoFactor.remove(user, req.sessionId, dto.code, true);
  }

  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('disable')
  @HttpCode(204)
  disable(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Signed,
    @Body() dto: CodeDto,
  ) {
    return this.twoFactor.remove(user, req.sessionId, dto.code, false);
  }
}
