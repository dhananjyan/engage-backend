import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CommonModule, UrcInterceptor } from '@engage-backend/common';
import { profileConfigSchema, validateConfig } from '@engage-backend/config';
import { PrismaService } from './prisma.service';
import { ProfileService } from './profile.service';
import { ProfileController } from './profile.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) => validateConfig(profileConfigSchema, config),
    }),
    CommonModule,
  ],
  controllers: [ProfileController],
  providers: [
    PrismaService,
    ProfileService,
    {
      provide: APP_INTERCEPTOR,
      useClass: UrcInterceptor,
    },
  ],
  exports: [PrismaService],
})
export class AppModule {}
