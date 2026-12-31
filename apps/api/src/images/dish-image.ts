import {
  Body,
  BadRequestException,
  Controller,
  Injectable,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/sessions.service.js';
import { randomBytes } from 'node:crypto';
import { ListingStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CloudinaryClient } from './cloudinary.client.js';
import { buildImageUrl, signParams } from './cloudinary-signature.js';
import { ConfirmCoverImageDto } from './cover-image.dto.js';
import {
  ALLOWED_FORMATS,
  MAX_IMAGE_BYTES,
  UPLOAD_PRESET_NAME,
} from './image-rules.js';

// The only file names a dish may use: its own folder and a random name chosen here.
export type PhotoFolder = 'dishes' | 'packages';

// Removes a dish or specialty photo from Cloudinary. It never fails the request that asked.
export async function deletePhoto(
  cloudinary: CloudinaryClient,
  url: string | null | undefined,
): Promise<void> {
  const publicId = url?.match(
    /salekfeg\/(dishes|packages)\/[0-9a-f-]+\/[0-9a-f]{12}/,
  )?.[0];
  if (!publicId) return;
  await cloudinary.deleteImage(publicId).catch(() => {
    new Logger('Photos').error(`Could not delete from Cloudinary: ${publicId}`);
  });
}

export const dishPublicId = (itemId: string, folder: PhotoFolder = 'dishes') =>
  `salekfeg/${folder}/${itemId}/${randomBytes(6).toString('hex')}`;
export const isDishPublicIdFor = (
  itemId: string,
  publicId: string,
  folder: PhotoFolder = 'dishes',
) => new RegExp(`^salekfeg/${folder}/${itemId}/[0-9a-f]{12}$`).test(publicId);

@Injectable()
export class DishImageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryClient,
  ) {}

  // The restaurant comes from the session, so nobody can touch another restaurant's dish.
  private async ownDish(userId: string, itemId: string) {
    const item = await this.prisma.menuItem.findFirst({
      where: {
        id: itemId,
        restaurant: { ownerId: userId, status: ListingStatus.APPROVED },
      },
      select: { id: true, imageUrl: true },
    });
    if (!item) throw new NotFoundException('Dish not found.');
    return item;
  }

  async signature(user: AuthenticatedUser, itemId: string) {
    const item = await this.ownDish(user.id, itemId);
    const { cloudName, apiKey, apiSecret } = this.cloudinary.settings();
    const publicId = dishPublicId(item.id);
    const timestamp = Math.floor(Date.now() / 1000);
    return {
      upload: {
        url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        apiKey,
        timestamp,
        publicId,
        uploadPreset: UPLOAD_PRESET_NAME,
        signature: signParams(
          { public_id: publicId, timestamp, upload_preset: UPLOAD_PRESET_NAME },
          apiSecret,
        ),
        maxBytes: MAX_IMAGE_BYTES,
        allowedFormats: [...ALLOWED_FORMATS],
      },
    };
  }

  async confirm(user: AuthenticatedUser, itemId: string, publicId: string) {
    const item = await this.ownDish(user.id, itemId);
    if (!isDishPublicIdFor(item.id, publicId)) {
      throw new BadRequestException('That upload is not valid.');
    }
    // Ask Cloudinary what it really stored.
    const stored = await this.cloudinary.getImage(publicId);
    if (
      !stored ||
      !(ALLOWED_FORMATS as readonly string[]).includes(stored.format) ||
      stored.bytes > MAX_IMAGE_BYTES
    ) {
      if (stored) await this.discard(publicId);
      throw new BadRequestException('Upload a JPEG, PNG or WebP under 5 MB.');
    }
    const imageUrl = buildImageUrl(
      this.cloudinary.settings().cloudName,
      publicId,
    );
    await this.save(item.id, imageUrl);
    if (item.imageUrl !== imageUrl) {
      await deletePhoto(this.cloudinary, item.imageUrl);
    }
    return { imageUrl };
  }

  async remove(user: AuthenticatedUser, itemId: string) {
    const item = await this.ownDish(user.id, itemId);
    await this.save(item.id, null);
    await deletePhoto(this.cloudinary, item.imageUrl);
    return { imageUrl: null };
  }

  private async save(id: string, imageUrl: string | null) {
    await this.prisma.menuItem.update({ where: { id }, data: { imageUrl } });
  }

  // Tidying up never fails the request.
  private async discard(publicId: string) {
    await this.cloudinary.deleteImage(publicId).catch(() => {});
  }
}

@Controller('me/restaurant/menu/items/:itemId/image')
@UseGuards(SessionAuthGuard)
export class DishImageController {
  constructor(private readonly images: DishImageService) {}

  @Post('signature')
  @HttpCode(200)
  signature(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.images.signature(user, itemId);
  }

  @Post()
  @HttpCode(200)
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: ConfirmCoverImageDto,
  ) {
    return this.images.confirm(user, itemId, dto.publicId);
  }

  @Delete()
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.images.remove(user, itemId);
  }
}

@Injectable()
export class PackageImageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryClient,
  ) {}

  // The chef comes from the session, so nobody can touch another chef's specialty.
  private async ownDish(userId: string, itemId: string) {
    const item = await this.prisma.chefPackage.findFirst({
      where: {
        id: itemId,
        chefProfile: { userId, status: ListingStatus.APPROVED },
      },
      select: { id: true, imageUrl: true },
    });
    if (!item) throw new NotFoundException('Specialty not found.');
    return item;
  }

  async signature(user: AuthenticatedUser, itemId: string) {
    const item = await this.ownDish(user.id, itemId);
    const { cloudName, apiKey, apiSecret } = this.cloudinary.settings();
    const publicId = dishPublicId(item.id, 'packages');
    const timestamp = Math.floor(Date.now() / 1000);
    return {
      upload: {
        url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        apiKey,
        timestamp,
        publicId,
        uploadPreset: UPLOAD_PRESET_NAME,
        signature: signParams(
          { public_id: publicId, timestamp, upload_preset: UPLOAD_PRESET_NAME },
          apiSecret,
        ),
        maxBytes: MAX_IMAGE_BYTES,
        allowedFormats: [...ALLOWED_FORMATS],
      },
    };
  }

  async confirm(user: AuthenticatedUser, itemId: string, publicId: string) {
    const item = await this.ownDish(user.id, itemId);
    if (!isDishPublicIdFor(item.id, publicId, 'packages')) {
      throw new BadRequestException('That upload is not valid.');
    }
    // Ask Cloudinary what it really stored.
    const stored = await this.cloudinary.getImage(publicId);
    if (
      !stored ||
      !(ALLOWED_FORMATS as readonly string[]).includes(stored.format) ||
      stored.bytes > MAX_IMAGE_BYTES
    ) {
      if (stored) await this.discard(publicId);
      throw new BadRequestException('Upload a JPEG, PNG or WebP under 5 MB.');
    }
    const imageUrl = buildImageUrl(
      this.cloudinary.settings().cloudName,
      publicId,
    );
    await this.save(item.id, imageUrl);
    if (item.imageUrl !== imageUrl) {
      await deletePhoto(this.cloudinary, item.imageUrl);
    }
    return { imageUrl };
  }

  async remove(user: AuthenticatedUser, itemId: string) {
    const item = await this.ownDish(user.id, itemId);
    await this.save(item.id, null);
    await deletePhoto(this.cloudinary, item.imageUrl);
    return { imageUrl: null };
  }

  private async save(id: string, imageUrl: string | null) {
    await this.prisma.chefPackage.update({ where: { id }, data: { imageUrl } });
  }

  // Tidying up never fails the request.
  private async discard(publicId: string) {
    await this.cloudinary.deleteImage(publicId).catch(() => {});
  }
}

@Controller('me/chef/packages/:itemId/image')
@UseGuards(SessionAuthGuard)
export class PackageImageController {
  constructor(private readonly images: PackageImageService) {}

  @Post('signature')
  @HttpCode(200)
  signature(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.images.signature(user, itemId);
  }

  @Post()
  @HttpCode(200)
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: ConfirmCoverImageDto,
  ) {
    return this.images.confirm(user, itemId, dto.publicId);
  }

  @Delete()
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.images.remove(user, itemId);
  }
}
