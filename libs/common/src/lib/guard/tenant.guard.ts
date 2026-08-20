import {
  Injectable,
  CanActivate,
  ExecutionContext,
  BadRequestException,
} from '@nestjs/common';
import { RequestContextStore } from '../context/context.store';

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly contextStore: RequestContextStore) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const tenantId = request.headers['x-tenant-id'] || this.contextStore.getTenantId();

    if (!tenantId) {
      throw new BadRequestException('Missing or invalid tenant configuration (x-tenant-id header is required)');
    }

    request.tenantId = tenantId;
    return true;
  }
}
