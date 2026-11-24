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
import { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryClient } from './cloudinary.client.js';
import {
  buildImageUrl,
  isCoverPublicIdFor,
  newCoverPublicId,
  publicIdFromImageUrl,
  signParams,
} from './cloudinary-signature.js';
import {
  ALLOWED_FORMATS,
  MAX_IMAGE_BYTES,
  UPLOAD_PRESET_NAME,
} from './image-rules.js';

export const IMAGE_NO_RESTAURANT_MESSAGE = 'You do not have a restaurant yet.';
export const IMAGE_NOT_APPROVED_MESSAGE =
  'Your restaurant must be approved before you can add an image.';
export const INVALID_UPLOAD_MESSAGE = 'That upload is not valid. Please try again.';
export const UPLOAD_NOT_FOUND_MESSAGE =
  'We could not find your upload. Please try again.';
export const IMAGE_WRONG_FORMAT_MESSAGE = 'Please use a JPEG, PNG or WebP image.';
export const IMAGE_TOO_LARGE_MESSAGE =
  'That image is larger than 5 MB. Please choose a smaller one.';
export const IMAGE_CHANGED_MESSAGE =
  'Your restaurant was changed while we were saving. Please try again.';
export const NO_IMAGE_MESSAGE = 'Your restaurant does not have an image.';

@Injectable()
export class CoverImageService {
  private readonly logger = new Logger(CoverImageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cloudinary: CloudinaryClient,
  ) {}

  // The restaurant always comes from the session, never from the request.
  private async approvedRestaurant(
    userId: string,
  ): Promise<{ id: string; imageUrl: string | null }> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { ownerId: userId },
      select: { id: true, status: true, imageUrl: true },
    });
    if (!restaurant) {
      throw new NotFoundException(IMAGE_NO_RESTAURANT_MESSAGE);
    }
    if (restaurant.status !== ListingStatus.APPROVED) {
      throw new ConflictException(IMAGE_NOT_APPROVED_MESSAGE);
    }
    return { id: restaurant.id, imageUrl: restaurant.imageUrl };
  }

  // Deleting a file from Cloudinary is tidy-up, never a reason to fail the request.
  // If it fails, the file is left behind and the problem is logged. No Cloudinary text is logged.
  private async discard(publicId: string): Promise<void> {
    try {
      await this.cloudinary.deleteImage(publicId);
    } catch {
      this.logger.error(`Could not delete an image from Cloudinary: ${publicId}`);
    }
  }

  // Gives the browser everything it needs to upload ONE image to ONE file name we chose.
  // The signature covers that name, so it cannot be used to upload anywhere else.
  async createSignature(user: AuthenticatedUser) {
    const restaurant = await this.approvedRestaurant(user.id);
    const { cloudName, apiKey, apiSecret } = this.cloudinary.settings();

    const publicId = newCoverPublicId(restaurant.id);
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
    const restaurant = await this.approvedRestaurant(user.id);

    // Only the exact name we would have given THIS restaurant. Another restaurant's name,
    // a made-up name and a malformed one all get the same answer.
    if (!isCoverPublicIdFor(restaurant.id, publicId)) {
      throw new BadRequestException(INVALID_UPLOAD_MESSAGE);
    }

    const { cloudName } = this.cloudinary.settings();
    const oldPublicId = restaurant.imageUrl
      ? publicIdFromImageUrl(cloudName, restaurant.id, restaurant.imageUrl)
      : null;

    // Confirming the image that is already in place changes nothing.
    if (oldPublicId === publicId) {
      return { imageUrl: restaurant.imageUrl };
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

    // The address is built from our own cloud name and the file name we chose.
    const imageUrl = buildImageUrl(cloudName, publicId);

    await this.prisma.$transaction(async (tx) => {
      // The status and the current image are part of the condition, so a change made at the same
      // moment makes this write match nothing, and it can never overwrite that change.
      const result = await tx.restaurant.updateMany({
        where: {
          id: restaurant.id,
          ownerId: user.id,
          status: ListingStatus.APPROVED,
          imageUrl: restaurant.imageUrl,
        },
        data: { imageUrl },
      });
      if (result.count !== 1) {
        throw new ConflictException(IMAGE_CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'restaurant.image_updated',
          targetType: 'restaurant',
          targetId: restaurant.id,
          metadata: { format: stored.format, bytes: stored.bytes },
          ipAddress,
        },
        tx,
      );
    });

    // Only after the new image is safely saved do we delete the old one.
    if (oldPublicId) {
      await this.discard(oldPublicId);
    }

    return { imageUrl };
  }

  async remove(user: AuthenticatedUser, ipAddress?: string) {
    const restaurant = await this.approvedRestaurant(user.id);
    if (!restaurant.imageUrl) {
      throw new NotFoundException(NO_IMAGE_MESSAGE);
    }

    const { cloudName } = this.cloudinary.settings();
    const oldPublicId = publicIdFromImageUrl(
      cloudName,
      restaurant.id,
      restaurant.imageUrl,
    );

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.restaurant.updateMany({
        where: {
          id: restaurant.id,
          ownerId: user.id,
          status: ListingStatus.APPROVED,
          imageUrl: restaurant.imageUrl,
        },
        data: { imageUrl: null },
      });
      if (result.count !== 1) {
        throw new ConflictException(IMAGE_CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'restaurant.image_removed',
          targetType: 'restaurant',
          targetId: restaurant.id,
          ipAddress,
        },
        tx,
      );
    });

    if (oldPublicId) {
      await this.discard(oldPublicId);
    }

    return { imageUrl: null };
  }
}