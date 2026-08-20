import { Injectable } from '@nestjs/common';
import { CommonLogger } from '@engage-backend/common';

export interface PushProvider {
  send(token: string, subject: string, body: any): Promise<{ providerMessageId: string; providerName: string }>;
}

@Injectable()
export class FcmProvider implements PushProvider {
  constructor(private readonly logger: CommonLogger) {}

  async send(token: string, subject: string, body: any) {
    this.logger.log(`[FCM] Dispatching push payload to: ${token}`);
    if (token.includes('fail-fcm')) {
      throw new Error('FCM transient communication failure (Simulated)');
    }
    return {
      providerMessageId: `fcm-${Math.random().toString(36).substring(2, 11)}`,
      providerName: 'fcm',
    };
  }
}

@Injectable()
export class ApnsProvider implements PushProvider {
  constructor(private readonly logger: CommonLogger) {}

  async send(token: string, subject: string, body: any) {
    this.logger.log(`[APNs] Dispatching fallback push to: ${token}`);
    if (token.includes('fail-apns')) {
      throw new Error('APNs transient transmission failure (Simulated)');
    }
    return {
      providerMessageId: `apns-${Math.random().toString(36).substring(2, 11)}`,
      providerName: 'apns',
    };
  }
}
