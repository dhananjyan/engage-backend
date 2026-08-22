import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  BadRequestException,
  HttpStatus,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { RequestContextStore } from '../context/context.store';
import { CommonLogger } from '../logger/logger.service';

@Injectable()
export class UrcInterceptor implements NestInterceptor {
  constructor(
    private readonly contextStore: RequestContextStore,
    private readonly logger: CommonLogger,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();

    if (context.getType() === 'http') {
      const headers = request.headers || {};
      const requestId = headers['x-request-id'];
      const timestamp = headers['x-timestamp'];
      const tenantId = headers['x-tenant-id'];

      if (!requestId) {
        const serviceName = process.env['SERVICE_NAME'] || 'gateway-service';
        this.logger.customLog(
          'error',
          serviceName,
          'UrcInterceptor.intercept',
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
          'UrcInterceptor.intercept',
          'Missing required header: x-timestamp',
          { headers }
        );
        throw new BadRequestException({
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'Missing required header: x-timestamp',
        });
      }

      // Bind to AsyncLocalStorage
      return new Observable((subscriber) => {
        this.contextStore.run(
          {
            requestId: String(requestId),
            timestamp: String(timestamp),
            tenantId: tenantId ? String(tenantId) : undefined,
          },
          () => {
            const method = request.method;
            const url = request.url;
            const serviceName = process.env['SERVICE_NAME'] || 'gateway-service';

            next.handle().subscribe({
              next: (val) => {
                const response = context.switchToHttp().getResponse();
                const statusCode = response?.statusCode || 200;

                this.logger.customLog(
                  'info',
                  serviceName,
                  'UrcInterceptor',
                  `API hit: ${method} ${url} completed - Status: ${statusCode} - URC: req=${requestId}, ts=${timestamp}, tenant=${tenantId || 'N/A'}`
                );

                subscriber.next(val);
              },
              error: (err) => {
                const statusCode = err?.status || err?.statusCode || 500;

                this.logger.customLog(
                  'error',
                  serviceName,
                  'UrcInterceptor',
                  `API hit: ${method} ${url} failed - Status: ${statusCode} - URC: req=${requestId}, ts=${timestamp}, tenant=${tenantId || 'N/A'} - Error: ${err.message}`
                );

                subscriber.error(err);
              },
              complete: () => {
                subscriber.complete();
              },
            });
          }
        );
      });
    }

    return next.handle();
  }
}
