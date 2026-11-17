import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
  ) {}

  // At most 5 registrations per 15 minutes from one IP address.
  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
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
}
