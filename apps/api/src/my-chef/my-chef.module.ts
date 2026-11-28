import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ChefPackagesController } from './chef-packages.controller.js';
import { ChefPackagesService } from './chef-packages.service.js';
import { MyChefController } from './my-chef.controller.js';
import { MyChefService } from './my-chef.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [MyChefController, ChefPackagesController],
  providers: [MyChefService, ChefPackagesService],
})
export class MyChefModule {}