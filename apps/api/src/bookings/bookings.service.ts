import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import {
  addDays,
  isValidCalendarDate,
  toDateColumn,
  todayInLondon,
  fromDateColumn,
} from '../common/dates.js';
import {
  BookingStatus,
  ListingStatus,
  type Prisma,
} from '../generated/prisma/client.js';
import { orderContactFrom } from '../orders/order-contact.js';
import { newOrderReference } from '../orders/order-reference.js';
import { parseUkPostcode } from '../orders/uk-postcode.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RequestBookingDto } from './bookings.dto.js';

const REPLY_HOURS = 48;
const OPEN: BookingStatus[] = ['REQUESTED', 'QUOTED', 'AWAITING_PAYMENT'];

export const BOOKING_NOT_FOUND_MESSAGE = 'Booking not found.';
export const BOOKING_CHANGED_MESSAGE =
  'This booking can no longer be changed that way. Please refresh.';

const select = {
  id: true,
  reference: true,
  status: true,
  packageName: true,
  date: true,
  time: true,
  guests: true,
  addressLine: true,
  postcode: true,
  customerName: true,
  customerPhone: true,
  note: true,
  priceInPence: true,
  paidAt: true,
  completedAt: true,
  customerConfirmedAt: true,
  problemReportedAt: true,
  payoutStatus: true,
  hasIngredients: true,
  ingredientsInPence: true,
  declineReason: true,
  expiresAt: true,
  chefProfile: { select: { displayName: true } },
} as const;

type Row = Prisma.ChefBookingGetPayload<{ select: typeof select }>;

// The chef sees only the area and first name until the customer has paid.
function view(row: Row, reader: 'customer' | 'chef') {
  const {
    id: _id,
    chefProfile,
    addressLine,
    postcode,
    customerName,
    customerPhone,
    date,
    ...rest
  } = row;
  const full =
    reader === 'customer' ||
    row.status === BookingStatus.CONFIRMED ||
    row.status === BookingStatus.COMPLETED;
  return {
    ...rest,
    date: fromDateColumn(date),
    chefName: chefProfile.displayName,
    customerName: full ? customerName : customerName.split(' ')[0],
    customerPhone: full ? customerPhone : null,
    addressLine: full ? addressLine : null,
    postcode: full ? postcode : postcode.split(' ')[0],
  };
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async request(
    user: AuthenticatedUser,
    dto: RequestBookingDto,
    ipAddress?: string,
  ) {
    const chosen = await this.prisma.chefPackage.findFirst({
      where: {
        id: dto.packageId,
        isActive: true,
        chefProfile: { status: ListingStatus.APPROVED },
      },
      select: {
        name: true,
        chefProfile: {
          select: {
            id: true,
            userId: true,
            availableWeekdays: true,
            minimumNoticeDays: true,
            blockedDates: { select: { date: true } },
          },
        },
      },
    });
    if (!chosen) throw new NotFoundException('This package is not available.');
    const chef = chosen.chefProfile;
    if (chef.userId === user.id)
      throw new BadRequestException('You cannot book yourself.');

    this.checkDate(dto.date, chef);

    const postcode = parseUkPostcode(dto.postcode);
    if (!postcode) throw new BadRequestException('Enter a full UK postcode.');

    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { firstName: true, lastName: true, phone: true },
    });
    const contact = orderContactFrom({
      firstName: account?.firstName ?? '',
      lastName: account?.lastName ?? '',
      phone: account?.phone || dto.phone || null,
    });
    if (!contact.ok) throw new ConflictException(contact.message);

    const now = Date.now();
    const row = await this.prisma.chefBooking.create({
      data: {
        reference: newOrderReference().replace('SF-', 'BK-'),
        customerId: user.id,
        chefProfileId: chef.id,
        packageName: chosen.name,
        date: toDateColumn(dto.date),
        time: dto.time,
        guests: dto.guests,
        hasIngredients: dto.hasIngredients,
        addressLine: dto.addressLine,
        postcode: `${postcode.outward} ${postcode.inward}`,
        customerName: contact.name,
        customerPhone: contact.phone,
        note: dto.note || null,
        // 48 hours to reply, or the start of the booking day if that comes first.
        expiresAt: new Date(
          Math.min(
            now + REPLY_HOURS * 3_600_000,
            toDateColumn(dto.date).getTime(),
          ),
        ),
      },
      select,
    });
    await this.record(user.id, 'booking.requested', row, ipAddress);
    return view(row, 'customer');
  }

  private checkDate(
    date: string,
    chef: {
      availableWeekdays: number[];
      minimumNoticeDays: number;
      blockedDates: { date: Date }[];
    },
  ) {
    const today = todayInLondon();
    if (!isValidCalendarDate(date) || date > addDays(today, 365)) {
      throw new BadRequestException('Choose a real date within the next year.');
    }
    // At least tomorrow, even when the chef asks for no notice.
    if (date < addDays(today, Math.max(1, chef.minimumNoticeDays))) {
      throw new BadRequestException(
        'This chef needs more notice. Choose a later date.',
      );
    }
    const weekday = toDateColumn(date).getUTCDay() || 7;
    if (
      !chef.availableWeekdays.includes(weekday) ||
      chef.blockedDates.some((blocked) => fromDateColumn(blocked.date) === date)
    ) {
      throw new BadRequestException('This chef is not available on that date.');
    }
  }

  async listMine(user: AuthenticatedUser) {
    return this.list({ customerId: user.id }, 'customer');
  }

  async listAll() {
    await this.expireOld();
    const rows = await this.prisma.chefBooking.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select,
    });
    return rows.map((row) => view(row, 'customer'));
  }

  async listForChef(user: AuthenticatedUser) {
    const chef = await this.chefOf(user.id);
    return this.list({ chefProfileId: chef.id }, 'chef');
  }

  approve(user: AuthenticatedUser, reference: string, ip?: string) {
    return this.change(
      user.id,
      reference,
      { customerId: user.id },
      ['QUOTED'],
      {
        status: 'AWAITING_PAYMENT',
      },
      'customer',
      ip,
    );
  }

  cancelMine(user: AuthenticatedUser, reference: string, ip?: string) {
    return this.change(
      user.id,
      reference,
      { customerId: user.id },
      OPEN,
      {
        status: 'CANCELLED',
      },
      'customer',
      ip,
    );
  }

  async quote(
    user: AuthenticatedUser,
    reference: string,
    priceInPence: number,
    ip?: string,
    ingredientsInPence = 0,
  ) {
    const chef = await this.chefOf(user.id);
    if (chef.status !== ListingStatus.APPROVED) {
      throw new ConflictException('Your chef profile is not approved.');
    }
    if (chef.stripeAccountStatus !== 'ACTIVE') {
      throw new ConflictException('Set up payouts before quoting a price.');
    }
    const booking = await this.prisma.chefBooking.findFirst({
      where: { reference, chefProfileId: chef.id },
      select: { hasIngredients: true },
    });
    if (booking && booking.hasIngredients !== (ingredientsInPence === 0)) {
      throw new BadRequestException(
        booking.hasIngredients
          ? 'The customer has the ingredients, so do not charge for them.'
          : 'Add the cost of the ingredients you will buy.',
      );
    }
    return this.change(
      user.id,
      reference,
      { chefProfileId: chef.id },
      ['REQUESTED'],
      {
        status: 'QUOTED',
        priceInPence: priceInPence + ingredientsInPence,
        ingredientsInPence,
      },
      'chef',
      ip,
    );
  }

  async decline(
    user: AuthenticatedUser,
    reference: string,
    reason: string,
    ip?: string,
  ) {
    const chef = await this.chefOf(user.id);
    return this.change(
      user.id,
      reference,
      { chefProfileId: chef.id },
      ['REQUESTED'],
      {
        status: 'DECLINED',
        declineReason: reason,
      },
      'chef',
      ip,
    );
  }

  async cancelAsChef(user: AuthenticatedUser, reference: string, ip?: string) {
    const chef = await this.chefOf(user.id);
    return this.change(
      user.id,
      reference,
      { chefProfileId: chef.id },
      OPEN,
      {
        status: 'CANCELLED',
      },
      'chef',
      ip,
    );
  }

  private async chefOf(userId: string) {
    const chef = await this.prisma.chefProfile.findUnique({
      where: { userId },
      select: { id: true, status: true, stripeAccountStatus: true },
    });
    if (!chef)
      throw new NotFoundException('You do not have a chef profile yet.');
    return chef;
  }

  // Unanswered requests and unapproved prices expire when they are next read.
  private async expireOld() {
    await this.prisma.chefBooking.updateMany({
      where: {
        status: { in: ['REQUESTED', 'QUOTED'] },
        expiresAt: { lte: new Date() },
      },
      data: { status: 'EXPIRED' },
    });
  }

  private async list(
    where: Prisma.ChefBookingWhereInput,
    reader: 'customer' | 'chef',
  ) {
    await this.expireOld();
    const rows = await this.prisma.chefBooking.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      select,
    });
    return rows.map((row) => view(row, reader));
  }

  private async change(
    actorId: string,
    reference: string,
    owner: Prisma.ChefBookingWhereInput,
    from: BookingStatus[],
    data: Prisma.ChefBookingUpdateManyMutationInput,
    reader: 'customer' | 'chef',
    ipAddress?: string,
  ) {
    await this.expireOld();
    const where = { ...owner, reference };
    const found = await this.prisma.chefBooking.findFirst({ where, select });
    if (!found) throw new NotFoundException(BOOKING_NOT_FOUND_MESSAGE);

    // A quoted price stays open until the booking day, not only for the first 48 hours.
    const { count } = await this.prisma.chefBooking.updateMany({
      where: { ...where, status: { in: from } },
      data: {
        ...data,
        ...(data.status === 'QUOTED' ? { expiresAt: found.date } : {}),
      },
    });
    if (count !== 1) throw new ConflictException(BOOKING_CHANGED_MESSAGE);

    const row = await this.prisma.chefBooking.findFirstOrThrow({
      where,
      select,
    });
    await this.record(
      actorId,
      `booking.${row.status.toLowerCase()}`,
      row,
      ipAddress,
    );
    return view(row, reader);
  }

  private record(
    actorId: string,
    action: string,
    row: Row,
    ipAddress?: string,
  ) {
    return this.audit.record({
      actorId,
      action,
      targetType: 'chef_booking',
      targetId: row.id,
      metadata: { reference: row.reference },
      ipAddress,
    });
  }
}
