import { ChefPresenceController } from './chef-presence.js';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ImagesModule } from '../images/images.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ChefDaysOffController } from './chef-days-off.controller.js';
import { ChefDaysOffService } from './chef-days-off.service.js';
import { ChefPackagesController } from './chef-packages.controller.js';
import { ChefPackagesService } from './chef-packages.service.js';
import { ChefPhotoController } from './chef-photo.controller.js';
import { ChefPhotoService } from './chef-photo.service.js';
import { ChefPortfolioController } from './chef-portfolio.controller.js';
import { ChefPortfolioService } from './chef-portfolio.service.js';
import { MyChefController } from './my-chef.controller.js';
import { MyChefService } from './my-chef.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule, ImagesModule],
  controllers: [ChefPresenceController, 
    MyChefController,
    ChefPackagesController,
    ChefDaysOffController,
    ChefPhotoController,
    ChefPortfolioController,
  ],
  providers: [
    MyChefService,
    ChefPackagesService,
    ChefDaysOffService,
    ChefPhotoService,
    ChefPortfolioService,
  ],
})
export class MyChefModule {}