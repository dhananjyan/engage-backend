import { Injectable } from '@nestjs/common';
import { CommonLogger } from '@engage-backend/common';

export interface EmailProvider {
  send(to: string, subject: string, body: any): Promise<{ providerMessageId: string; providerName: string }>;
}

@Injectable()
export class SendGridProvider implements EmailProvider {
  constructor(private readonly logger: CommonLogger) {}

  async send(to: string, subject: string, body: any) {
    this.logger.log(`[SendGrid] Dispatching email payload to: ${to}`);
    if (to.includes('fail-sendgrid')) {
      throw new Error('SendGrid transient network error (Simulated)');
    }
    return {
      providerMessageId: `sg-${Math.random().toString(36).substring(2, 11)}`,
      providerName: 'sendgrid',
    };
  }
}

@Injectable()
export class SesProvider implements EmailProvider {
  constructor(private readonly logger: CommonLogger) {}

  async send(to: string, subject: string, body: any) {
    this.logger.log(`[Amazon SES] Dispatching fallback email to: ${to}`);
    if (to.includes('fail-ses')) {
      throw new Error('SES transient engine failure (Simulated)');
    }
    return {
      providerMessageId: `ses-${Math.random().toString(36).substring(2, 11)}`,
      providerName: 'ses',
    };
  }
}
