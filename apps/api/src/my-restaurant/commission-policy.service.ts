import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  COMMISSION_POLICY_VERSION,
  effectiveCommissionBasisPoints,
} from '../payments/money.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const COMMISSION_NO_RESTAURANT_MESSAGE =
  'You do not have a restaurant yet.';

const select = {
  id: true,
  commissionBasisPoints: true,
  commissionPolicyAcceptedAt: true,
  commissionPolicyVersion: true,
  commissionAcceptedBasisPoints: true,
} as const;

type Row = {
  commissionBasisPoints: number | null;
  commissionPolicyAcceptedAt: Date | null;
  commissionPolicyVersion: string | null;
  commissionAcceptedBasisPoints: number | null;
};

@Injectable()
export class CommissionPolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(user: AuthenticatedUser) {
    const { row, platform } = await this.load(user);
    return this.view(row, platform);
  }

  // The restaurant agrees to the CURRENT terms and rate. Both are stored for the record.
  // Agreeing again to the same terms changes nothing.
  async accept(user: AuthenticatedUser, ipAddress?: string) {
    const { row, platform } = await this.load(user);
    const rate = effectiveCommissionBasisPoints(
      row.commissionBasisPoints,
      platform,
    );
    const already =
      row.commissionPolicyVersion === COMMISSION_POLICY_VERSION &&
      row.commissionAcceptedBasisPoints === rate;
    if (already) return this.view(row, platform);

    const acceptedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.restaurant.update({
        where: { id: row.id },
        data: {
          commissionPolicyAcceptedAt: acceptedAt,
          commissionPolicyVersion: COMMISSION_POLICY_VERSION,
          commissionAcceptedBasisPoints: rate,
        },
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'restaurant.commission_policy_accepted',
          targetType: 'restaurant',
          targetId: row.id,
          metadata: {
            version: COMMISSION_POLICY_VERSION,
            commissionBasisPoints: rate,
          },
          ipAddress,
        },
        tx,
      );
    });
    return this.get(user);
  }

  private async load(user: AuthenticatedUser) {
    const row = await this.prisma.restaurant.findUnique({
      where: { ownerId: user.id },
      select,
    });
    if (!row) throw new NotFoundException(COMMISSION_NO_RESTAURANT_MESSAGE);
    const settings = await this.prisma.platformSettings.findUnique({
      where: { id: 'default' },
      select: { commissionBasisPoints: true },
    });
    return { row: { ...row }, platform: settings?.commissionBasisPoints };
  }

  private view(row: Row, platform: number | undefined) {
    const rate = effectiveCommissionBasisPoints(
      row.commissionBasisPoints,
      platform,
    );
    return {
      currentVersion: COMMISSION_POLICY_VERSION,
      commissionBasisPoints: rate,
      acceptedVersion: row.commissionPolicyVersion,
      acceptedAt: row.commissionPolicyAcceptedAt,
      acceptedBasisPoints: row.commissionAcceptedBasisPoints,
      // True only when they agreed to the current terms AND the rate they pay today.
      accepted:
        row.commissionPolicyVersion === COMMISSION_POLICY_VERSION &&
        row.commissionAcceptedBasisPoints === rate,
    };
  }
}
