import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { TerminusModule } from '@nestjs/terminus';
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from '@nestjs/core';
import Redis from 'ioredis';
import {
  CommonModule,
  GlobalExceptionFilter,
  RedisThrottlerStorage,
  UrcGuard,
  UrcInterceptor,
} from '@engage-backend/common';
import { gatewayConfigSchema, validateConfig } from '@engage-backend/config';

import { GatewayAuthGuard } from './gateway-auth.guard';
import { GatewayThrottlerGuard } from './gateway-throttler.guard';
import { ApiKeyResolverService } from './api-key-resolver.service';
import { GatewayExceptionFilter } from './gateway-exception.filter';

// Controllers
import { IngestionGatewayController } from './controllers/ingestion.controller';
import { ProfileGatewayController } from './controllers/profile.controller';
import { SegmentationGatewayController } from './controllers/segmentation.controller';
import { TemplateGatewayController } from './controllers/template.controller';
import { CampaignGatewayController } from './controllers/campaign.controller';
import { ReportingGatewayController } from './controllers/reporting.controller';
import { HealthController } from './controllers/health.controller';
import { RedisHealthIndicator } from './controllers/redis-health.indicator';
import { PostgresHealthIndicator } from './controllers/postgres-health.indicator';
import { AuthController } from './controllers/auth.controller';
import { AuthService } from './auth.service';
import { PrismaService } from './prisma.service';

// Proxies
import { IngestionProxyService } from './proxies/ingestion-proxy.service';
import { ProfileProxyService } from './proxies/profile-proxy.service';
import { SegmentationProxyService } from './proxies/segmentation-proxy.service';
import { TemplateProxyService } from './proxies/template-proxy.service';
import { CampaignProxyService } from './proxies/campaign-proxy.service';
import { ReportingProxyService } from './proxies/reporting-proxy.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) => validateConfig(gatewayConfigSchema, config),
    }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_SECRET'),
        signOptions: { expiresIn: (configService.get<string>('JWT_EXPIRY') || '1d') as any },
      }),
      inject: [ConfigService],
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const redisUrl = configService.get<string>('REDIS_URL');
        const storage = new RedisThrottlerStorage(redisUrl);
        return {
          throttlers: [
            {
              name: 'ingest',
              ttl: configService.get<number>('THROTTLE_INGEST_TTL'),
              limit: configService.get<number>('THROTTLE_INGEST_LIMIT'),
            },
            {
              name: 'admin',
              ttl: configService.get<number>('THROTTLE_ADMIN_TTL'),
              limit: configService.get<number>('THROTTLE_ADMIN_LIMIT'),
            },
            {
              name: 'auth',
              ttl: configService.get<number>('THROTTLE_AUTH_TTL') || 60,
              limit: configService.get<number>('THROTTLE_AUTH_LIMIT') || 5,
            },
          ],
          storage,
        };
      },
      inject: [ConfigService],
    }),
    CommonModule,
    TerminusModule,
  ],
  controllers: [
    IngestionGatewayController,
    ProfileGatewayController,
    SegmentationGatewayController,
    TemplateGatewayController,
    CampaignGatewayController,
    ReportingGatewayController,
    HealthController,
    AuthController,
  ],
  providers: [
    {
      provide: 'REDIS_CLIENT',
      useFactory: (configService: ConfigService) => {
        const url = configService.get<string>('REDIS_URL');
        return new Redis(url, { maxRetriesPerRequest: null });
      },
      inject: [ConfigService],
    },
    ApiKeyResolverService,
    GatewayAuthGuard,
    RedisHealthIndicator,
    PostgresHealthIndicator,
    PrismaService,
    AuthService,

    // Proxies
    IngestionProxyService,
    ProfileProxyService,
    SegmentationProxyService,
    TemplateProxyService,
    CampaignProxyService,
    ReportingProxyService,

    // Global Guard Configuration (Ordered strictly)
    {
      provide: APP_GUARD,
      useClass: UrcGuard, // First: Enforces URC headers and ALS context entry
    },
    {
      provide: APP_GUARD,
      useClass: GatewayAuthGuard, // Second: Identifies tenant context (JWT/API key) and adds to context
    },
    {
      provide: APP_GUARD,
      useClass: GatewayThrottlerGuard, // Third: Rate limits request per-tenant context
    },

    // Global Interceptor Configuration
    {
      provide: APP_INTERCEPTOR,
      useClass: UrcInterceptor, // Log every request end stats
    },

    // Global exception filter provider
    {
      provide: APP_FILTER,
      useClass: GatewayExceptionFilter,
    },
  ],
})
export class AppModule {}
export { GatewayExceptionFilter, GlobalExceptionFilter };
