import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { RequestContextStore } from './context/context.store';
import { CommonLogger } from './logger/logger.service';
import { UrcInterceptor } from './interceptor/urc.interceptor';
import { GlobalExceptionFilter } from './filter/exception.filter';
import { HttpClientService } from './http/http-client.service';
import { TenantGuard } from './guard/tenant.guard';
import { InternalAuthGuard } from './guard/internal-auth.guard';
import { HealthController } from './health/health.controller';

@Module({
  imports: [HttpModule],
  controllers: [HealthController],
  providers: [
    RequestContextStore,
    CommonLogger,
    UrcInterceptor,
    GlobalExceptionFilter,
    HttpClientService,
    TenantGuard,
    InternalAuthGuard,
  ],
  exports: [
    RequestContextStore,
    CommonLogger,
    UrcInterceptor,
    GlobalExceptionFilter,
    HttpClientService,
    TenantGuard,
    InternalAuthGuard,
  ],
})
export class CommonModule {}
