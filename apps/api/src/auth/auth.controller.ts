import { EmailVerificationService } from './email-verification.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { LoginDto } from './login.dto.js';
import { RegisterDto } from './register.dto.js';
import { SessionAuthGuard } from './session-auth.guard.js';
import type { AuthenticatedRequest } from './session-auth.guard.js';
import {
  clearSessionCookie,
  extractSessionToken,
  setSessionCookie,
} from './session-cookie.js';
import { SessionsService } from './sessions.service.js';
import type { AuthenticatedUser } from './sessions.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly verification: EmailVerificationService,
  ) {}

  // At most 5 registrations per 15 minutes from one IP address.
  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  async register(@Body() dto: RegisterDto) {
    const result = await this.auth.register(dto);
    this.verification.sendInBackground(dto.email);
    return result;
  }

  // At most 10 login attempts per 15 minutes from one IP address.
  @Throttle({ default: { limit: 10, ttl: 15 * 60 * 1000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, expiresAt, user } = await this.auth.login(dto, {
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });

    // The token travels only in the HttpOnly cookie, never in the response body.
    setSessionCookie(res, token, expiresAt);
    return { user };
  }

  // Always succeeds, so it cannot be used to probe whether a token is valid.
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = extractSessionToken(req);
    if (token) {
      await this.sessions.revoke(token);
    }

    clearSessionCookie(res);
    return { message: 'Logged out' };
  }

  // Who am I? Only works with a valid session.
  @UseGuards(SessionAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }

  // The logged-in user's own active sessions. The user id comes from the session,
  // never from the request, so nobody can ask for someone else's list.
  @UseGuards(SessionAuthGuard)
  @Get('sessions')
  async listSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    const sessions = await this.sessions.listForUser(user.id);

    return {
      sessions: sessions.map((session) => ({
        ...session,
        current: session.id === req.sessionId,
      })),
    };
  }

  // Ends one of the logged-in user's own sessions. A session that belongs to
  // someone else and a session that does not exist both get the same 404.
  @UseGuards(SessionAuthGuard)
  @Delete('sessions/:id')
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const removed = await this.sessions.revokeOwned(user.id, id);
    if (!removed) {
      throw new NotFoundException('Session not found');
    }

    // If they ended the session they are using, clear its cookie as well.
    if (id === req.sessionId) {
      clearSessionCookie(res);
    }

    return { message: 'Session ended' };
  }
}