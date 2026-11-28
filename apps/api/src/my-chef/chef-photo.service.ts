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
  isChefPhotoPublicIdFor,
  newChefPhotoPublicId,
  publicIdFromChefPhotoUrl,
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
  UPLOAD_PRESET_NAME,
} from '../images/image-rules.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EDITABLE_STATUSES } from './my-chef.service.js';

export const PHOTO_NO_CHEF_MESSAGE = 'You do not have a home chef profile yet.';
export const PHOTO_PENDING_MESSAGE =
  'Your application is being reviewed, so your photo cannot be changed right now.';
export const PHOTO_SUSPENDED_MESSAGE =
  'This profile is suspended. Please contact support.';
export const PHOTO_CHANGED_MESSAGE =
  'Your profile was changed while we were saving. Please try again.';
export const NO_PHOTO_MESSAGE = 'Your profile does not have a photo.';

interface OwnProfile {
  id: string;
  status: ListingStatus;
  photoUrl: string | null;
}

@Injectable()
export class ChefPhotoService {
  private readonly logger = new Logger(ChefPhotoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cloudinary: CloudinaryClient,
  ) {}

  // The profile always comes from the session, never from the request. The photo follows the same
  // rule as packages and days off: editable while a draft, rejected or approved.
  private async editableProfile(userId: string): Promise<OwnProfile> {
    const chef = await this.prisma.chefProfile.findUnique({
      where: { userId },
      select: { id: true, status: true, photoUrl: true },
    });
    if (!chef) {
      throw new NotFoundException(PHOTO_NO_CHEF_MESSAGE);
    }
    if (!EDITABLE_STATUSES.includes(chef.status)) {
      throw new ConflictException(
        chef.status === ListingStatus.PENDING_APPROVAL
          ? PHOTO_PENDING_MESSAGE
          : PHOTO_SUSPENDED_MESSAGE,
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

  // Gives the browser what it needs to upload ONE image to ONE file name we chose.
  async createSignature(user: AuthenticatedUser) {
    const chef = await this.editableProfile(user.id);
    const { cloudName, apiKey, apiSecret } = this.cloudinary.settings();

    const publicId = newChefPhotoPublicId(chef.id);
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

    // Only the exact name we would have given THIS chef.
    if (!isChefPhotoPublicIdFor(chef.id, publicId)) {
      throw new BadRequestException(INVALID_UPLOAD_MESSAGE);
    }

    const { cloudName } = this.cloudinary.settings();
    const oldPublicId = chef.photoUrl
      ? publicIdFromChefPhotoUrl(cloudName, chef.id, chef.photoUrl)
      : null;

    // Confirming the photo that is already in place changes nothing.
    if (oldPublicId === publicId) {
      return { photoUrl: chef.photoUrl };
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

    const photoUrl = buildImageUrl(cloudName, publicId);

    await this.prisma.$transaction(async (tx) => {
      // The status and the current photo are part of the condition, so a change made at the same
      // moment makes this write match nothing, and it can never overwrite that change.
      const result = await tx.chefProfile.updateMany({
        where: {
          id: chef.id,
          userId: user.id,
          status: chef.status,
          photoUrl: chef.photoUrl,
        },
        data: { photoUrl },
      });
      if (result.count !== 1) {
        throw new ConflictException(PHOTO_CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.photo_updated',
          targetType: 'chef_profile',
          targetId: chef.id,
          metadata: { format: stored.format, bytes: stored.bytes },
          ipAddress,
        },
        tx,
      );
    });

    // Only after the new photo is safely saved do we delete the old one.
    if (oldPublicId) {
      await this.discard(oldPublicId);
    }

    return { photoUrl };
  }

  async remove(user: AuthenticatedUser, ipAddress?: string) {
    const chef = await this.editableProfile(user.id);
    if (!chef.photoUrl) {
      throw new NotFoundException(NO_PHOTO_MESSAGE);
    }

    const { cloudName } = this.cloudinary.settings();
    const oldPublicId = publicIdFromChefPhotoUrl(cloudName, chef.id, chef.photoUrl);

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.chefProfile.updateMany({
        where: {
          id: chef.id,
          userId: user.id,
          status: chef.status,
          photoUrl: chef.photoUrl,
        },
        data: { photoUrl: null },
      });
      if (result.count !== 1) {
        throw new ConflictException(PHOTO_CHANGED_MESSAGE);
      }

      await this.audit.record(
        {
          actorId: user.id,
          action: 'chef.photo_removed',
          targetType: 'chef_profile',
          targetId: chef.id,
          ipAddress,
        },
        tx,
      );
    });

    if (oldPublicId) {
      await this.discard(oldPublicId);
    }

    return { photoUrl: null };
  }
}