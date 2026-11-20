import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Short text, numbers and true/false only. Nothing nested, nothing long.
export type AuditMetadata = Record<string, string | number | boolean | null>;

export interface AuditEntry {
  // The user who did it. Use null for actions the system takes by itself.
  actorId: string | null;
  // A short label like "restaurant.approved".
  action: string;
  // What it was done to, like "restaurant".
  targetType: string;
  targetId: string;
  metadata?: AuditMetadata;
  ipAddress?: string;
}

// Either the normal database handle, or the handle given inside a transaction.
export type AuditWriter = Pick<Prisma.TransactionClient, 'auditLog'>;

const ACTION_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const TARGET_TYPE_PATTERN = /^[a-z][a-z0-9_]*$/;

const MAX_METADATA_KEYS = 20;
const MAX_METADATA_TEXT = 500;
const MAX_IP_LENGTH = 64;

// A metadata key containing any of these is refused, so secrets can never be logged by accident.
const FORBIDDEN_KEY_PARTS = [
  'password',
  'passwd',
  'token',
  'secret',
  'hash',
  'cookie',
  'authorization',
  'apikey',
  'api_key',
  'cvv',
  'card',
];

function assertSafeMetadata(metadata: AuditMetadata): void {
  const keys = Object.keys(metadata);

  if (keys.length > MAX_METADATA_KEYS) {
    throw new Error(`Audit metadata may have at most ${MAX_METADATA_KEYS} keys.`);
  }

  for (const key of keys) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_KEY_PARTS.some((part) => lower.includes(part))) {
      throw new Error(`Audit metadata key "${key}" is not allowed.`);
    }

    const value = metadata[key];
    if (typeof value === 'string' && value.length > MAX_METADATA_TEXT) {
      throw new Error(`Audit metadata value for "${key}" is too long.`);
    }
  }
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  // Adds one row to the audit log. Pass the transaction handle as "writer" when the
  // action itself runs inside a transaction, so the record and the action stand or fall together.
  async record(entry: AuditEntry, writer?: AuditWriter): Promise<void> {
    if (!ACTION_PATTERN.test(entry.action)) {
      throw new Error(`Audit action "${entry.action}" is not a valid label.`);
    }
    if (!TARGET_TYPE_PATTERN.test(entry.targetType)) {
      throw new Error(`Audit target type "${entry.targetType}" is not valid.`);
    }
    if (entry.metadata) {
      assertSafeMetadata(entry.metadata);
    }

    const target = writer ?? this.prisma;

    await target.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        metadata: entry.metadata,
        ipAddress: entry.ipAddress?.slice(0, MAX_IP_LENGTH),
      },
    });
  }
}