import { Injectable, LoggerService, Inject, Optional } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextStore } from '../context/context.store';

@Injectable()
export class CommonLogger implements LoggerService {
  constructor(
    private readonly contextStore: RequestContextStore,
    @Optional() private readonly pinoLogger?: PinoLogger,
  ) {}

  log(message: any, ...optionalParams: any[]) {
    this.writeLog('info', message, optionalParams);
  }

  error(message: any, ...optionalParams: any[]) {
    this.writeLog('error', message, optionalParams);
  }

  warn(message: any, ...optionalParams: any[]) {
    this.writeLog('warn', message, optionalParams);
  }

  debug(message: any, ...optionalParams: any[]) {
    this.writeLog('debug', message, optionalParams);
  }

  verbose(message: any, ...optionalParams: any[]) {
    this.writeLog('trace', message, optionalParams);
  }

  // Custom logging helper required by the prompt
  customLog(
    level: 'info' | 'error' | 'warn' | 'debug',
    serviceName: string,
    classMethod: string,
    message: string,
    meta?: any
  ) {
    const context = this.contextStore.get();
    const payload = {
      service: serviceName,
      urc: context?.requestId || 'N/A',
      timestamp: context?.timestamp || new Date().toISOString(),
      level,
      context: classMethod,
      message,
      ...(meta ? { meta: this.maskObject(meta) } : {}),
    };

    if (this.pinoLogger) {
      if (level === 'error') {
        this.pinoLogger.error(payload);
      } else if (level === 'warn') {
        this.pinoLogger.warn(payload);
      } else if (level === 'debug') {
        this.pinoLogger.debug(payload);
      } else {
        this.pinoLogger.info(payload);
      }
    } else {
      console.log(JSON.stringify(payload));
    }
  }

  private writeLog(level: string, message: any, optionalParams: any[]) {
    const context = this.contextStore.get();
    const serviceName = process.env['SERVICE_NAME'] || 'unknown-service';
    
    let classMethod = 'App';
    let meta: any = {};

    if (optionalParams.length > 0) {
      const lastParam = optionalParams[optionalParams.length - 1];
      if (typeof lastParam === 'string') {
        classMethod = lastParam;
        if (optionalParams.length > 1) {
          meta = optionalParams[0];
        }
      } else {
        meta = lastParam;
      }
    }

    const payload = {
      service: serviceName,
      urc: context?.requestId || 'N/A',
      timestamp: context?.timestamp || new Date().toISOString(),
      level,
      context: classMethod,
      message: typeof message === 'string' ? message : JSON.stringify(message),
      meta: this.maskObject(meta),
    };

    if (this.pinoLogger) {
      this.pinoLogger[level === 'trace' ? 'trace' : level === 'info' ? 'info' : level === 'warn' ? 'warn' : level === 'debug' ? 'debug' : 'error'](payload);
    } else {
      console.log(JSON.stringify(payload));
    }
  }

  private maskObject(obj: any): any {
    if (!obj || typeof obj !== 'object') {
      return obj;
    }

    const seen = new WeakSet();

    const redact = (val: any): any => {
      if (!val || typeof val !== 'object') {
        return val;
      }
      if (seen.has(val)) {
        return '[Circular]';
      }
      seen.add(val);

      if (Array.isArray(val)) {
        return val.map(redact);
      }

      const result: any = {};
      const redactKeys = [
        'email',
        'phone',
        'phonenumber',
        'password',
        'ssn',
        'birthdate',
        'token',
        'apikey',
        'x-api-key',
        'x-internal-api-key',
        'authorization',
      ];

      for (const key of Object.keys(val)) {
        const lowerKey = key.toLowerCase();
        if (redactKeys.includes(lowerKey)) {
          if (typeof val[key] === 'string' && lowerKey === 'email' && val[key].includes('@')) {
            const [user, domain] = val[key].split('@');
            const firstChar = user[0] || '';
            const lastChar = user.length > 1 ? user[user.length - 1] : '';
            result[key] = `${firstChar}***${lastChar}@${domain}`;
          } else {
            result[key] = '[REDACTED]';
          }
        } else {
          result[key] = redact(val[key]);
        }
      }
      return result;
    };

    return redact(obj);
  }
}
