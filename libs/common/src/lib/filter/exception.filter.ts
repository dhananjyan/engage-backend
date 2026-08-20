import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';
import { CommonLogger } from '../logger/logger.service';
import { RequestContextStore } from '../context/context.store';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let message = 'Internal server error';
    if (exception instanceof HttpException) {
      const res = exception.getResponse();
      if (typeof res === 'object' && res !== null && 'message' in res) {
        const msgVal = (res as any).message;
        message = Array.isArray(msgVal) ? msgVal.join(', ') : String(msgVal);
      } else if (typeof res === 'string') {
        message = res;
      } else {
        message = exception.message;
      }
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    const context = this.contextStore.get();
    const requestId = context?.requestId || 'N/A';
    const timestamp = context?.timestamp || new Date().toISOString();

    // Log the structured error
    this.logger.customLog(
      'error',
      process.env['SERVICE_NAME'] || 'unknown-service',
      'GlobalExceptionFilter.catch',
      message,
      { exception: exception instanceof Error ? exception.stack : exception }
    );

    response.status(status).json({
      statusCode: status,
      message,
      requestId,
      timestamp,
    });
  }
}
