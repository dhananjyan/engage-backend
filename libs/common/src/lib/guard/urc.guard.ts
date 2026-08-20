import { Injectable, CanActivate, ExecutionContext, BadRequestException, HttpStatus } from '@nestjs/common';
import { RequestContextStore } from '../context/context.store';
import { CommonLogger } from '../logger/logger.service';

@Injectable()
export class UrcGuard implements CanActivate {
  constructor(
    private readonly contextStore: RequestContextStore,
    private readonly logger: CommonLogger,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const headers = request.headers || {};
    const requestId = headers['x-request-id'];
    const timestamp = headers['x-timestamp'];

    if (!requestId) {
      const serviceName = process.env['SERVICE_NAME'] || 'gateway-service';
      this.logger.customLog(
        'error',
        serviceName,
        'UrcGuard.canActivate',
        'Missing required header: x-request-id',
        { headers }
      );
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'Missing required header: x-request-id',
      });
    }

    if (!timestamp) {
      const serviceName = process.env['SERVICE_NAME'] || 'gateway-service';
      this.logger.customLog(
        'error',
        serviceName,
        'UrcGuard.canActivate',
        'Missing required header: x-timestamp',
        { headers }
      );
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'Missing required header: x-timestamp',
      });
    }

    this.contextStore.enterWith({
      requestId: String(requestId),
      timestamp: String(timestamp),
    });

    return true;
  }
}
