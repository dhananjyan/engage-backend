import { Controller, Get, Res } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Response } from 'express';

@Controller('health')
export class HealthController {
  constructor(private readonly moduleRef: ModuleRef) {}

  @Get()
  async check(@Res() res: Response) {
    const details: any = {};
    let isHealthy = true;

    // Check PostgreSQL connection if PrismaService is present
    try {
      const prismaService = this.moduleRef.get('PrismaService', { strict: false });
      if (prismaService && typeof (prismaService as any).$queryRaw === 'function') {
        await (prismaService as any).$queryRaw`SELECT 1`;
        details.database = 'up';
      }
    } catch (err) {
      details.database = 'down';
      isHealthy = false;
    }

    // Check Redis connection if REDIS_CLIENT token is present
    try {
      const redisClient = this.moduleRef.get('REDIS_CLIENT', { strict: false });
      if (redisClient && typeof (redisClient as any).ping === 'function') {
        const pingRes = await (redisClient as any).ping();
        details.redis = pingRes === 'PONG' ? 'up' : 'down';
        if (details.redis === 'down') {
          isHealthy = false;
        }
      }
    } catch (err) {
      details.redis = 'down';
      isHealthy = false;
    }

    if (isHealthy) {
      return res.status(200).json({
        status: 'up',
        timestamp: new Date().toISOString(),
        details,
      });
    } else {
      return res.status(503).json({
        status: 'down',
        timestamp: new Date().toISOString(),
        details,
      });
    }
  }
}
