import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';

@Injectable()
export class ApiKeyResolverService {
  private staticApiKeys = new Map<string, string>();

  constructor(private readonly configService: ConfigService) {
    const mapping = this.configService.get<string>('API_KEY_MAPPING') || '';
    if (mapping) {
      const entries = mapping.split(',');
      for (const entry of entries) {
        const [key, tenantId] = entry.split(':');
        if (key && tenantId) {
          const hashed = createHash('sha256').update(key.trim()).digest('hex');
          this.staticApiKeys.set(hashed, tenantId.trim());
        }
      }
    }
  }

  async resolveTenantId(apiKey: string): Promise<string | null> {
    const hashed = createHash('sha256').update(apiKey.trim()).digest('hex');
    return this.staticApiKeys.get(hashed) || null;
  }
}
