import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Response } from 'express';
import { isAxiosError, AxiosError } from 'axios';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';

@Injectable()
@Catch()
export class GatewayExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

    const request = ctx.getRequest<any>();
    const context = this.contextStore.get();
    const requestId =
      context?.requestId ||
      (request?.headers ? (request.headers['x-request-id'] as string) : undefined) ||
      'N/A';
    const timestamp =
      context?.timestamp ||
      (request?.headers ? (request.headers['x-timestamp'] as string) : undefined) ||
      new Date().toISOString();

    // 1. Handle Axios errors from downstream microservices
    if (this.isAxiosError(exception)) {
      if (exception.response) {
        const status = exception.response.status;
        const data = exception.response.data;

        let message = exception.message || 'Downstream request failed';

        if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
          if ('message' in data) {
            const msg = (data as any).message;
            message = Array.isArray(msg) ? msg.join(', ') : String(msg);
          } else if ('error' in data) {
            message = String((data as any).error);
          }

          this.logger.customLog(
            'error',
            process.env['SERVICE_NAME'] || 'gateway-service',
            'GatewayExceptionFilter.catch',
            `Downstream service error [${status}]: ${message}`,
            {
              status,
              downstreamUrl: exception.config?.url,
              method: exception.config?.method,
              data,
            }
          );

          return response.status(status).json({
            ...data,
            statusCode: status,
            message,
            requestId: (data as any).requestId || requestId,
            timestamp: (data as any).timestamp || timestamp,
          });
        }

        if (Array.isArray(data)) {
          message = data.join(', ');
          this.logger.customLog(
            'error',
            process.env['SERVICE_NAME'] || 'gateway-service',
            'GatewayExceptionFilter.catch',
            `Downstream service error [${status}]: ${message}`,
            {
              status,
              downstreamUrl: exception.config?.url,
              method: exception.config?.method,
              data,
            }
          );

          return response.status(status).json({
            statusCode: status,
            message,
            details: data,
            requestId,
            timestamp,
          });
        }

        if (typeof data === 'string' && data.trim().length > 0) {
          message = data;
        }

        this.logger.customLog(
          'error',
          process.env['SERVICE_NAME'] || 'gateway-service',
          'GatewayExceptionFilter.catch',
          `Downstream service error [${status}]: ${message}`,
          {
            status,
            downstreamUrl: exception.config?.url,
            method: exception.config?.method,
            data,
          }
        );

        return response.status(status).json({
          statusCode: status,
          message,
          requestId,
          timestamp,
        });
      }

      // No response received from downstream (network down, timeout, connection refused)
      let status = HttpStatus.BAD_GATEWAY;
      let message = 'Bad Gateway: Downstream service unavailable';

      if (exception.code === 'ECONNABORTED' || exception.code === 'ETIMEDOUT') {
        status = HttpStatus.GATEWAY_TIMEOUT;
        message = 'Gateway Timeout: Downstream service timed out';
      } else if (exception.code === 'ECONNREFUSED') {
        status = HttpStatus.BAD_GATEWAY;
        message = 'Bad Gateway: Downstream service connection refused';
      } else if (exception.message) {
        message = exception.message;
      }

      this.logger.customLog(
        'error',
        process.env['SERVICE_NAME'] || 'gateway-service',
        'GatewayExceptionFilter.catch',
        `Downstream connection error [${status}]: ${message}`,
        {
          code: exception.code,
          downstreamUrl: exception.config?.url,
          method: exception.config?.method,
        }
      );

      return response.status(status).json({
        statusCode: status,
        message,
        requestId,
        timestamp,
      });
    }

    // 2. Handle standard NestJS HttpExceptions (from gateway's own guards, pipes, controllers)
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();

      let message = 'Internal server error';
      if (typeof res === 'object' && res !== null && 'message' in res) {
        const msgVal = (res as any).message;
        message = Array.isArray(msgVal) ? msgVal.join(', ') : String(msgVal);
      } else if (typeof res === 'string') {
        message = res;
      } else {
        message = exception.message;
      }

      this.logger.customLog(
        'error',
        process.env['SERVICE_NAME'] || 'gateway-service',
        'GatewayExceptionFilter.catch',
        message,
        { exception: exception.stack }
      );

      if (typeof res === 'object' && res !== null && !Array.isArray(res)) {
        return response.status(status).json({
          ...res,
          statusCode: status,
          message,
          requestId,
          timestamp,
        });
      }

      return response.status(status).json({
        statusCode: status,
        message,
        requestId,
        timestamp,
      });
    }

    // 3. Fallback for generic unhandled exceptions
    const status = HttpStatus.INTERNAL_SERVER_ERROR;
    const message = exception instanceof Error ? exception.message : 'Internal server error';

    this.logger.customLog(
      'error',
      process.env['SERVICE_NAME'] || 'gateway-service',
      'GatewayExceptionFilter.catch',
      message,
      { exception: exception instanceof Error ? exception.stack : exception }
    );

    return response.status(status).json({
      statusCode: status,
      message,
      requestId,
      timestamp,
    });
  }

  private isAxiosError(err: unknown): err is AxiosError {
    return (
      isAxiosError(err) ||
      (Boolean(err) &&
        typeof err === 'object' &&
        'isAxiosError' in err &&
        Boolean((err as any).isAxiosError))
    );
  }
}
