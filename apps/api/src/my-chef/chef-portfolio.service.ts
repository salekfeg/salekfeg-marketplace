import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { ListingStatus } from '../generated/prisma/client.js';
import { CloudinaryClient } from '../images/cloudinary.client.js';
import {
  buildImageUrl,
  isChefPortfolioPublicIdFor,
  newChefPortfolioPublicId,
  publicIdFromChefPortfolioUrl,
  signParams,
} from '../images/cloudinary-signature.js';
import {
  IMAGE_TOO_LARGE_MESSAGE,
  IMAGE_WRONG_FORMAT_MESSAGE,
  INVALID_UPLOAD_MESSAGE,
  UPLOAD_NOT_FOUND_MESSAGE,
} from '../images/cover-image.service.js';
import {
  ALLOWED_FORMATS,
  MAX_IMAGE_BYTES,
  MAX_PORTFOLIO_IMAGES,
  UPLOAD_PRESET_NAME,
} from '../images/image-rules.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EDITABLE_STATUSES } from './my-chef.service.js';

export const PORTFOLIO_NO_CHEF_MESSAGE =
  'You do not have a home visit chef profile yet.';
export const PORTFOLIO_PENDING_MESSAGE =
  'Your application is being reviewed, so your gallery cannot be changed right now.';
export const PORTFOLIO_SUSPENDED_MESSAGE =
  'This profile is suspended. Please contact support.';
export const PORTFOLIO_FULL_MESSAGE = `You can have at most ${MAX_PORTFOLIO_IMAGES} gallery photos. Remove one to add another.`;
export const PORTFOLIO_IMAGE_NOT_FOUND_MESSAGE = 'Gallery photo not found';

// What a chef may see about their own gallery photos. The profile id is never sent.
const imageSelect = { id: true, imageUrl: true } as const;

@Injectable()
export class ChefPortfolioService {
  private readonly logger = new Logger(ChefPortfolioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cloudinary: CloudinaryClient,
  ) {}

  // The profile always comes from the session, never from the request.
  private async ownProfile(
    userId: string,
  ): Promise<{ id: string; status: ListingStatus }> {
    const chef = await this.prisma.chefProfile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    });
    if (!chef) {
      throw new NotFoundException(PORTFOLIO_NO_CHEF_MESSAGE);
    }
    return chef;
  }

  // The gallery follows the same rule as the profile photo, packages and days off: editable while
  // a draft, rejected or approved, and locked while pending review or suspended.
  private async editableProfile(
    userId: string,
  ): Promise<{ id: string; status: ListingStatus }> {
    const chef = await this.ownProfile(userId);
    if (!EDITABLE_STATUSES.includes(chef.status)) {
      throw new ConflictException(
        chef.status === ListingStatus.PENDING_APPROVAL
          ? PORTFOLIO_PENDING_MESSAGE
          : PORTFOLIO_SUSPENDED_MESSAGE,
      );
    }
    return chef;
  }

  // Deleting a file from Cloudinary is tidy-up, never a reason to fail the request.
  private async discard(publicId: string): Promise<void> {
    try {
      await this.cloudinary.deleteImage(publicId);
    } catch {
      this.logger.error(`Could not delete an image from Cloudinary: ${publicId}`);
    }
  }

  // The chef sees their whole gallery, in every status.
  async list(user: AuthenticatedUser) {
    const chef = await this.ownProfile(user.id);

    const images = await this.prisma.chefPortfolioImage.findMany({
      where: { chefProfileId: chef.id },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: imageSelect,
    });

    return { images };
  }

  // Gives the browser what it needs to upload ONE image to ONE file name we chose.
  async createSignature(user: AuthenticatedUser) {
    const chef = await this.editableProfile(user.id);

    const count = await this.prisma.chefPortfolioImage.count({
      where: { chefProfileId: chef.id },
    });
    if (count >= MAX_PORTFOLIO_IMAGES) {
      throw new ConflictException(PORTFOLIO_FULL_MESSAGE);
    }

    const { cloudName, apiKey, apiSecret } = this.cloudinary.settings();
    const publicId = newChefPortfolioPublicId(chef.id);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signParams(
      { public_id: publicId, timestamp, upload_preset: UPLOAD_PRESET_NAME },
      apiSecret,
    );

    return {
      upload: {
        url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        apiKey,
        timestamp,
        publicId,
        uploadPreset: UPLOAD_PRESET_NAME,
        signature,
        maxBytes: MAX_IMAGE_BYTES,
        allowedFormats: [...ALLOWED_FORMATS],
      },
    };
  }

  async confirm(user: AuthenticatedUser, publicId: string, ipAddress?: string) {
    const chef = await this.editableProfile(user.id);

    // Only the exact kind of name we would have given THIS chef for a gallery photo.
    if (!isChefPortfolioPublicIdFor(chef.id, publicId)) {
      throw new BadRequestException(INVALID_UPLOAD_MESSAGE);
    }

    const { cloudName } = this.cloudinary.settings();
    const imageUrl = buildImageUrl(cloudName, publicId);

    // Confirming a photo that is already in the gallery changes nothing.
    const already = await this.prisma.chefPortfolioImage.findFirst({
      where: { chefProfileId: chef.id, imageUrl },
      select: imageSelect,
    });
    if (already) {
      return { image: already };
    }

    // A full gallery has no room, so the file that was just uploaded is deleted, not left behind.
    const count = await this.prisma.chefPortfolioImage.count({
      where: { chefProfileId: chef.id },
    });
    if (count >= MAX_PORTFOLIO_IMAGES) {
      await this.discard(publicId);
      throw new ConflictException(PORTFOLIO_FULL_MESSAGE);
    }

    // Ask Cloudinary what it really stored. We never trust a size or format sent by the browser.
    const stored = await this.cloudinary.getImage(publicId);
    if (!stored) {
      throw new BadRequestException(UPLOAD_NOT_FOUND_MESSAGE);
    }
    if (!(ALLOWED_FORMATS as readonly string[]).includes(stored.format)) {
      await this.discard(publicId);
      throw new BadRequestException(IMAGE_WRONG_FORMAT_MESSAGE);
    }
    if (stored.bytes > MAX_IMAGE_BYTES) {
      await this.discard(publicId);
      throw new BadRequestException(IMAGE_TOO_LARGE_MESSAGE);
    }

    const image = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chefPortfolioImage.create({
        data: { chefProfileId: chef.id, imageUrl },
        select: imageSelect,
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.portfolio_image_added',
          targetType: 'chef_portfolio_image',
          targetId: created.id,
          // The format and size only. The address is never logged.
          metadata: { format: stored.format, bytes: stored.bytes },
          ipAddress,
        },
        tx,
      );
      return created;
    });

    return { image };
  }

  async remove(user: AuthenticatedUser, id: string, ipAddress?: string) {
    const chef = await this.editableProfile(user.id);

    // The chef's profile is part of the condition, so another chef's photo looks exactly like a
    // photo that does not exist.
    const found = await this.prisma.chefPortfolioImage.findFirst({
      where: { id, chefProfileId: chef.id },
      select: imageSelect,
    });
    if (!found) {
      throw new NotFoundException(PORTFOLIO_IMAGE_NOT_FOUND_MESSAGE);
    }

    const { cloudName } = this.cloudinary.settings();
    const publicId = publicIdFromChefPortfolioUrl(cloudName, chef.id, found.imageUrl);

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.chefPortfolioImage.deleteMany({
        where: { id, chefProfileId: chef.id },
      });
      if (result.count !== 1) {
        throw new NotFoundException(PORTFOLIO_IMAGE_NOT_FOUND_MESSAGE);
      }
      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.portfolio_image_removed',
          targetType: 'chef_portfolio_image',
          targetId: id,
          metadata: { chefProfileId: chef.id },
          ipAddress,
        },
        tx,
      );
    });

    // Only after the database change is safe do we delete the file.
    if (publicId) {
      await this.discard(publicId);
    }

    return { message: 'Gallery photo removed' };
  }
}