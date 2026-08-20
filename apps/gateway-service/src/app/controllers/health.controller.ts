import { Controller, Get } from '@nestjs/common';
import { HealthCheckService, HealthCheck } from '@nestjs/terminus';
import { RedisHealthIndicator } from './redis-health.indicator';
import { PostgresHealthIndicator } from './postgres-health.indicator';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly redisHealthIndicator: RedisHealthIndicator,
    private readonly postgresHealthIndicator: PostgresHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  async check() {
    return this.health.check([
      () => this.redisHealthIndicator.isHealthy('redis'),
      () => this.postgresHealthIndicator.isHealthy('postgres'),
    ]);
  }
}
