import {
  Controller,
  Get,
  INestApplication,
  Logger,
  Module,
  UseGuards,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { AuthModule } from './../src/auth/auth.module.js';
import { Roles } from './../src/auth/roles.decorator.js';
import { FORBIDDEN_MESSAGE, RolesGuard } from './../src/auth/roles.guard.js';
import { SessionAuthGuard } from './../src/auth/session-auth.guard.js';
import { hashToken } from './../src/auth/sessions.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// A throwaway controller that exists only inside this test file.
// It is never part of the real API. It lets us prove the guards work.
@Controller('test-rbac')
class TestRbacController {
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('admin-only')
  adminOnly() {
    return { ok: 'admin area' };
  }

  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('HOME_CHEF')
  @Get('chef-only')
  chefOnly() {
    return { ok: 'chef area' };
  }

  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('HOME_CHEF', 'RESTAURANT_OWNER')
  @Get('chef-or-restaurant')
  chefOrRestaurant() {
    return { ok: 'chef or restaurant area' };
  }

  // Deliberate mistake: guarded, but no @Roles() listed.
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Get('forgot-roles')
  forgotRoles() {
    return { ok: 'should never be reachable' };
  }
}

@Module({ imports: [AuthModule], controllers: [TestRbacController] })
class TestRbacModule {}

describe('Role-based access control (e2e, database mocked)', () => {
  let app: INestApplication<App>;
  const findUnique = vi.fn();

  // Each fake token belongs to a user with exactly these roles.
  const tokens: Record<string, string[]> = {
    'customer-token': ['CUSTOMER'],
    'admin-token': ['CUSTOMER', 'ADMIN'],
    'chef-token': ['CUSTOMER', 'HOME_CHEF'],
    'restaurant-token': ['CUSTOMER', 'RESTAURANT_OWNER'],
  };

  function sessionFor(token: string) {
    return {
      id: `session-${token}`,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      lastUsedAt: new Date(),
      user: {
        id: `user-${token}`,
        email: `${token}@example.com`,
        firstName: 'Test',
        lastName: 'User',
        passwordHash: '$argon2id$never-in-a-response',
        status: 'ACTIVE',
        roles: tokens[token].map((role) => ({ role })),
      },
    };
  }

  beforeEach(async () => {
    findUnique.mockReset();
    findUnique.mockImplementation(
      async ({ where }: { where: { tokenHash: string } }) => {
        const token = Object.keys(tokens).find(
          (candidate) => hashToken(candidate) === where.tokenHash,
        );
        return token ? sessionFor(token) : null;
      },
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, TestRbacModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        session: { findUnique, update: vi.fn(), deleteMany: vi.fn() },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  const get = (path: string, token?: string) => {
    const call = request(app.getHttpServer()).get(`/test-rbac/${path}`);
    return token ? call.set('Cookie', `salekfeg_session=${token}`) : call;
  };

  it('lets an admin into the admin route', async () => {
    const res = await get('admin-only', 'admin-token').expect(200);

    expect(res.body).toEqual({ ok: 'admin area' });
  });

  it('keeps a customer out of the admin route with 403', async () => {
    const res = await get('admin-only', 'customer-token').expect(403);

    expect(res.body).toMatchObject({
      statusCode: 403,
      message: FORBIDDEN_MESSAGE,
      path: '/test-rbac/admin-only',
    });
  });

  it('keeps a chef and a restaurant owner out of the admin route', async () => {
    await get('admin-only', 'chef-token').expect(403);
    await get('admin-only', 'restaurant-token').expect(403);
  });

  it('answers 401, not 403, when nobody is logged in', async () => {
    await get('admin-only').expect(401);
    await get('admin-only', 'forged-token').expect(401);
  });

  it('lets a chef into the chef route but not a customer or admin', async () => {
    await get('chef-only', 'chef-token').expect(200);
    await get('chef-only', 'customer-token').expect(403);
    await get('chef-only', 'admin-token').expect(403);
  });

  it('allows either of two roles on a shared route', async () => {
    await get('chef-or-restaurant', 'chef-token').expect(200);
    await get('chef-or-restaurant', 'restaurant-token').expect(200);
    await get('chef-or-restaurant', 'customer-token').expect(403);
  });

  it('locks everyone out of a guarded route that forgot to list roles', async () => {
    await get('forgot-roles', 'admin-token').expect(403);
    await get('forgot-roles', 'customer-token').expect(403);
  });

  it('never leaks the password hash in a refusal', async () => {
    const res = await get('admin-only', 'customer-token').expect(403);

    expect(JSON.stringify(res.body)).not.toContain('argon2id');
  });
});
