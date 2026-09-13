import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CommonModule, UrcInterceptor } from '@engage-backend/common';
import { ingestionConfigSchema, validateConfig } from '@engage-backend/config';
import { PrismaService } from './prisma.service';
import { IngestionService } from './ingestion.service';
import { IngestionController } from './ingestion.controller';
import { CsvImportProcessor } from './csv-import.processor';
import Redis from 'ioredis';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) => validateConfig(ingestionConfigSchema, config),
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const redisUrl = configService.get<string>('REDIS_URL');
        const parsed = new URL(redisUrl);
        return {
          connection: {
            host: parsed.hostname,
            port: parseInt(parsed.port || '6379'),
            username: parsed.username || undefined,
            password: parsed.password || undefined,
            maxRetriesPerRequest: null,
          },
        };
      },
      inject: [ConfigService],
    }),
    BullModule.registerQueue(
      {
        name: 'csv-import-queue',
      },
      {
        name: 'profile-events',
      }
    ),
    CommonModule,
  ],
  controllers: [IngestionController],
  providers: [
    PrismaService,
    IngestionService,
    CsvImportProcessor,
    // Provide REDIS_CLIENT so libs/common health check controller can access it
    {
      provide: 'REDIS_CLIENT',
      useFactory: (configService: ConfigService) => {
        return new Redis(configService.get<string>('REDIS_URL'), {
          maxRetriesPerRequest: null,
        });
      },
      inject: [ConfigService],
    },
    // Register URC Interceptor globally
    {
      provide: APP_INTERCEPTOR,
      useClass: UrcInterceptor,
    },
  ],
  exports: [PrismaService],
})
export class AppModule {}
