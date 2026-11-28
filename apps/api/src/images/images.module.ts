import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CloudinaryClient } from './cloudinary.client.js';
import { CoverImageController } from './cover-image.controller.js';
import { CoverImageService } from './cover-image.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [CoverImageController],
  providers: [CoverImageService, CloudinaryClient],
  exports: [CloudinaryClient],
})
export class ImagesModule {}