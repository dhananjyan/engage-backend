import { Injectable, Inject } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { RequestContextStore } from '@engage-backend/common';

@Injectable()
export class GatewayThrottlerGuard extends ThrottlerGuard {
  @Inject(RequestContextStore)
  private readonly contextStore!: RequestContextStore;

  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const tenantId = this.contextStore.getTenantId();
    return tenantId || req.ip;
  }

  protected override async handleRequest(requestProps: any): Promise<boolean> {
    const { context, throttler } = requestProps;
    const req = context.switchToHttp().getRequest();
    const url = req.url;

    const isIngestRoute = url.includes('/ingestion/v1/events') || url.includes('/ingestion/v1/attributes');
    const isAuthRoute = url.includes('/engage/auth/v1/register') || url.includes('/engage/auth/v1/login');

    if (isAuthRoute) {
      if (throttler.name !== 'auth') {
        return true;
      }
    } else {
      if (throttler.name === 'auth') {
        return true;
      }
      if (throttler.name === 'ingest' && !isIngestRoute) {
        return true;
      }
      if (throttler.name === 'admin' && isIngestRoute) {
        return true;
      }
    }

    return super.handleRequest(requestProps);
  }
}
