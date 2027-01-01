import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

// Goes AFTER SessionAuthGuard. Ordering, booking and applying need a confirmed email address.
@Injectable()
export class VerifiedEmailGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user: { id: string } }>();
    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { emailVerifiedAt: true },
    });
    if (account?.emailVerifiedAt === null) {
      throw new HttpException(
        {
          error: 'EMAIL_NOT_VERIFIED',
          message:
            'Please confirm your email address first. Use the bar at the top of the page.',
        },
        403,
      );
    }
    return true;
  }
}
