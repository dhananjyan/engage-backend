import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CommonModule, UrcInterceptor } from '@engage-backend/common';
import { campaignConfigSchema, validateConfig } from '@engage-backend/config';
import { PrismaService } from './prisma.service';
import { CampaignService } from './campaign.service';
import { CampaignSchedulerService } from './campaign-scheduler.service';
import { CampaignController } from './campaign.controller';
import { CampaignSchedulerProcessor } from './campaign-scheduler.processor';
import Redis from 'ioredis';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) => validateConfig(campaignConfigSchema, config),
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
    BullModule.registerQueueAsync(
      {
        name: 'email-channel-queue',
        imports: [ConfigModule],
        useFactory: (configService: ConfigService) => ({
          name: configService.get<string>('EMAIL_QUEUE_NAME') || 'email-channel-service:send',
        }),
        inject: [ConfigService],
      },
      {
        name: 'push-channel-queue',
        imports: [ConfigModule],
        useFactory: (configService: ConfigService) => ({
          name: configService.get<string>('PUSH_QUEUE_NAME') || 'push-channel-service:send',
        }),
        inject: [ConfigService],
      }
    ),
    BullModule.registerQueue({
      name: 'campaign-scheduler-queue',
    }),
    CommonModule,
  ],
  controllers: [CampaignController],
  providers: [
    PrismaService,
    CampaignService,
    CampaignSchedulerService,
    CampaignSchedulerProcessor,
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
  exports: [PrismaService],
})
export class AppModule {}
