import { AuditModule } from '../audit/audit.module.js';
import { TwoFactorController, TwoFactorService } from './two-factor.js';
import {
  EmailVerificationController,
  EmailVerificationService,
} from './email-verification.js';
import {
  EmailService,
  PasswordResetController,
  PasswordResetService,
} from './password-reset.js';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [
    AuthController,
    PasswordResetController,
    EmailVerificationController,
    TwoFactorController,
  ],
  providers: [
    TwoFactorService,
    EmailVerificationService,
    EmailService,
    PasswordResetService,
    AuthService,
    PasswordService,
    SessionsService,
  ],
  exports: [SessionsService],
})
export class AuthModule {}
