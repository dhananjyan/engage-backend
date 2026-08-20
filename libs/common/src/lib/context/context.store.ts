import { AsyncLocalStorage } from 'async_hooks';
import { Injectable } from '@nestjs/common';

export interface RequestContext {
  requestId: string;
  timestamp: string;
  tenantId?: string;
  accountId?: string;
  role?: string;
}

@Injectable()
export class RequestContextStore {
  private static readonly als = new AsyncLocalStorage<RequestContext>();

  run<T>(context: RequestContext, callback: () => T): T {
    return RequestContextStore.als.run(context, callback);
  }

  enterWith(context: RequestContext): void {
    RequestContextStore.als.enterWith(context);
  }

  get(): RequestContext | undefined {
    return RequestContextStore.als.getStore();
  }

  getRequestId(): string | undefined {
    return this.get()?.requestId;
  }

  getTimestamp(): string | undefined {
    return this.get()?.timestamp;
  }

  getTenantId(): string | undefined {
    return this.get()?.tenantId;
  }

  getAccountId(): string | undefined {
    return this.get()?.accountId;
  }

  getRole(): string | undefined {
    return this.get()?.role;
  }
}
