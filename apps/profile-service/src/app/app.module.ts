import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CommonModule, UrcInterceptor } from '@engage-backend/common';
import { profileConfigSchema, validateConfig } from '@engage-backend/config';
import { PrismaService } from './prisma.service';
import { ProfileService } from './profile.service';
import { ProfileUpsertService } from './profile-upsert.service';
import { ProfileEventsProcessor } from './profile-events.processor';
import { ProfileController } from './profile.controller';
import Redis from 'ioredis';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) => validateConfig(profileConfigSchema, config),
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
    BullModule.registerQueue({
      name: 'profile-events',
    }),
    CommonModule,
  ],
  controllers: [ProfileController],
  providers: [
    PrismaService,
    ProfileService,
    ProfileUpsertService,
    ProfileEventsProcessor,
    {
      provide: 'REDIS_CLIENT',
      useFactory: (configService: ConfigService) => {
        return new Redis(configService.get<string>('REDIS_URL'), {
          maxRetriesPerRequest: null,
        });
      },
      inject: [ConfigService],
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: UrcInterceptor,
    },
  ],
  exports: [PrismaService, ProfileService, ProfileUpsertService],
})
export class AppModule {}
