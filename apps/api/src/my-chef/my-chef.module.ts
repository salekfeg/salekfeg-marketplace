import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { MyChefController } from './my-chef.controller.js';
import { MyChefService } from './my-chef.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [MyChefController],
  providers: [MyChefService],
})
export class MyChefModule {}