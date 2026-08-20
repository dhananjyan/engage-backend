import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RequestContextStore } from '@engage-backend/common';
import { ApiKeyResolverService } from './api-key-resolver.service';

@Injectable()
export class GatewayAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly apiKeyResolver: ApiKeyResolverService,
    private readonly contextStore: RequestContextStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const url = request.url;

    if (
      url.endsWith('/health') ||
      url.includes('/webhooks/') ||
      url.includes('/docs') ||
      url.includes('/engage/auth/v1/register') ||
      url.includes('/engage/auth/v1/login') ||
      url.includes('/engage/auth/v1/refresh')
    ) {
      return true;
    }

    let tenantId: string | null = null;
    let accountId: string | null = null;
    let role: string | null = null;

    const isIngestionPath =
      url.includes('/ingestion/v1/events') ||
      url.includes('/ingestion/v1/attributes');

    if (isIngestionPath) {
      const apiKey = request.headers['x-api-key'];
      if (!apiKey) {
        throw new UnauthorizedException('Missing x-api-key header on ingestion path');
      }

      tenantId = await this.apiKeyResolver.resolveTenantId(String(apiKey));
      if (!tenantId) {
        throw new UnauthorizedException('Invalid API key');
      }
    } else {
      const authHeader = request.headers['authorization'];
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedException('Missing or invalid Authorization header');
      }

      const token = authHeader.split(' ')[1];
      try {
        const secret = process.env['JWT_ACCESS_SECRET'] || process.env['JWT_SECRET'];
        const payload = await this.jwtService.verifyAsync(token, { secret });

        if (!payload || !payload.tenantId) {
          throw new UnauthorizedException('Invalid token payload: tenantId is required');
        }

        tenantId = payload.tenantId;
        accountId = payload.accountId || null;
        role = payload.role || null;
        request.user = payload;
      } catch (err: any) {
        if (err.name === 'TokenExpiredError' || err.message?.includes('expired')) {
          throw new UnauthorizedException('jwt expired');
        }
        throw new UnauthorizedException(err.message || 'Token verification failed');
      }
    }

    if (!tenantId) {
      throw new UnauthorizedException('Tenant context could not be resolved');
    }

    request.headers['x-tenant-id'] = tenantId;

    const store = this.contextStore.get();
    if (store) {
      store.tenantId = tenantId;
      if (accountId) store.accountId = accountId;
      if (role) store.role = role;
    }

    return true;
  }
}
