import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from './prisma.service';
import { HttpClientService, CommonLogger, RequestContextStore } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class ReportingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
    @InjectQueue('reporting-queue') private readonly reportingQueue: Queue,
  ) {}

  async getSummary(tenantId: string, campaignId: string) {
    this.logger.customLog(
      'info',
      'reporting-service',
      'ReportingService.getSummary',
      `Retrieving campaign metrics: ${campaignId}`,
      { tenantId }
    );

    const stats = await this.prisma.campaignStats.findFirst({
      where: { campaignId, tenantId },
    });

    if (!stats) {
      return {
        campaignId,
        sentCount: 0,
        deliveredCount: 0,
        openedCount: 0,
        clickedCount: 0,
        bouncedCount: 0,
        failedCount: 0,
        unsubscribedCount: 0,
      };
    }

    return stats;
  }

  async exportCampaignLogs(tenantId: string, campaignId: string): Promise<string> {
    this.logger.customLog(
      'info',
      'reporting-service',
      'ReportingService.exportCampaignLogs',
      `Exporting CSV logs for campaign: ${campaignId}`,
      { tenantId }
    );

    // 1. Fetch Campaign details
    let campaign: any;
    try {
      const campaignUrl = `${process.env.CAMPAIGN_SERVICE_URL}/engage/campaign/v1/campaigns/${campaignId}`;
      const res = await firstValueFrom(this.httpClient.get(campaignUrl));
      campaign = res.data;
    } catch (err: any) {
      throw new NotFoundException(`Campaign ID ${campaignId} not found in Campaign Service: ${err.message}`);
    }

    // 2. Fetch delivery logs
    let logs: any[] = [];
    try {
      const serviceUrl =
        campaign.channel === 'email'
          ? process.env.EMAIL_CHANNEL_SERVICE_URL
          : process.env.PUSH_CHANNEL_SERVICE_URL;
      const targetUrl = `${serviceUrl}/engage/${campaign.channel}-channel/v1/deliveries/${campaignId}`;
      
      const res = await firstValueFrom(this.httpClient.get(targetUrl));
      logs = res.data || [];
    } catch (err: any) {
      this.logger.customLog(
        'error',
        'reporting-service',
        'ReportingService.exportCampaignLogs',
        `Failed to retrieve deliveries log: ${err.message}`
      );
      throw new BadRequestException(`Delivery logs unavailable: ${err.message}`);
    }

    // 3. Format as CSV
    let csv = 'id,tenant_id,campaign_id,user_id,status,provider,provider_message_id,error_detail,event_at\n';
    for (const log of logs) {
      csv += `${log.id},${log.tenantId},${log.campaignId},${log.userId},${log.status},${log.provider},${log.providerMessageId || ''},"${(log.errorDetail || '').replace(/"/g, '""')}",${log.eventAt || ''}\n`;
    }

    return csv;
  }

  async enqueueWebhookEvent(tenantId: string, provider: string, payload: any) {
    this.logger.customLog(
      'info',
      'reporting-service',
      'ReportingService.enqueueWebhookEvent',
      `Enqueueing webhook event from provider: ${provider}`,
      { tenantId }
    );

    const context = this.contextStore.get();
    
    // Support SendGrid/FCM callback array structure
    const events = Array.isArray(payload) ? payload : [payload];

    for (const event of events) {
      // standard fields
      const campaignId = event.campaignId || event.campaign_id;
      const eventType = event.eventType || event.event; // 'delivered', 'opened', 'clicked', 'bounced', 'failed'
      const providerMessageId = event.providerMessageId || event.sg_message_id || event.message_id;

      if (!campaignId || !eventType || !providerMessageId) {
        this.logger.customLog(
          'warn',
          'reporting-service',
          'ReportingService.enqueueWebhookEvent',
          `Skipping incomplete webhook event properties`,
          { event }
        );
        continue;
      }

      await this.reportingQueue.add('stats-event-job', {
        tenantId,
        campaignId,
        eventType,
        providerMessageId,
        requestId: context?.requestId || 'N/A',
        timestamp: context?.timestamp || new Date().toISOString(),
      });
    }

    return { success: true };
  }

  validateSignature(provider: string, signature: string): boolean {
    const secret = process.env.WEBHOOK_SIGNATURE_KEY || 'default-secret';
    return signature === secret;
  }
}
