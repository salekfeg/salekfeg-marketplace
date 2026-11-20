import type { PrismaService } from '../prisma/prisma.service.js';
import { AuditService, type AuditWriter } from './audit.service.js';

describe('AuditService', () => {
  const create = vi.fn();
  let service: AuditService;

  const entry = {
    actorId: 'admin-1',
    action: 'restaurant.approved',
    targetType: 'restaurant',
    targetId: 'r1',
  };

  beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue({});
    const prisma = { auditLog: { create } } as unknown as PrismaService;
    service = new AuditService(prisma);
  });

  it('writes one row with the actor, action, target and details', async () => {
    await service.record({
      ...entry,
      metadata: { reason: 'Looks good', attempt: 1, urgent: false },
      ipAddress: '203.0.113.9',
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        actorId: 'admin-1',
        action: 'restaurant.approved',
        targetType: 'restaurant',
        targetId: 'r1',
        metadata: { reason: 'Looks good', attempt: 1, urgent: false },
        ipAddress: '203.0.113.9',
      },
    });
  });

  it('accepts a system action with no actor', async () => {
    await service.record({ ...entry, actorId: null });

    expect(create.mock.calls[0][0].data.actorId).toBeNull();
  });

  it('writes through the transaction handle when one is given, not the default one', async () => {
    const transactionCreate = vi.fn().mockResolvedValue({});
    const writer = { auditLog: { create: transactionCreate } } as unknown as AuditWriter;

    await service.record(entry, writer);

    expect(transactionCreate).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    'password',
    'passwordHash',
    'accessToken',
    'Authorization',
    'sessionCookie',
    'cardNumber',
  ])('refuses metadata with the key "%s" and writes nothing', async (key) => {
    await expect(
      service.record({ ...entry, metadata: { [key]: 'x' } }),
    ).rejects.toThrow();

    expect(create).not.toHaveBeenCalled();
  });

  it.each(['Approved', 'approved', 'restaurant.Approved'])(
    'refuses the action label "%s"',
    async (action) => {
      await expect(service.record({ ...entry, action })).rejects.toThrow();

      expect(create).not.toHaveBeenCalled();
    },
  );

  it('refuses a very long metadata value', async () => {
    await expect(
      service.record({ ...entry, metadata: { note: 'a'.repeat(501) } }),
    ).rejects.toThrow();

    expect(create).not.toHaveBeenCalled();
  });

  it('refuses metadata with too many keys', async () => {
    const metadata = Object.fromEntries(
      Array.from({ length: 21 }, (_, index) => [`key${index}`, index]),
    );

    await expect(service.record({ ...entry, metadata })).rejects.toThrow();

    expect(create).not.toHaveBeenCalled();
  });

  it('shortens an overlong IP address', async () => {
    await service.record({ ...entry, ipAddress: '1'.repeat(200) });

    expect(create.mock.calls[0][0].data.ipAddress).toHaveLength(64);
  });
});