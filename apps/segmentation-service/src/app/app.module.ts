import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CommonModule, UrcInterceptor } from '@engage-backend/common';
import { segmentationConfigSchema, validateConfig } from '@engage-backend/config';
import { PrismaService } from './prisma.service';
import { SegmentationService } from './segmentation.service';
import { SegmentationController } from './segmentation.controller';
import { IngestionQueryClient } from './ingestion-query.client';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) => validateConfig(segmentationConfigSchema, config),
    }),
    CommonModule,
  ],
  controllers: [SegmentationController],
  providers: [
    PrismaService,
    SegmentationService,
    IngestionQueryClient,
    {
      provide: APP_INTERCEPTOR,
      useClass: UrcInterceptor,
    },
  ],
  exports: [PrismaService],
})
export class AppModule {}
