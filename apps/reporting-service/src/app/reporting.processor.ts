import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { PrismaService } from './prisma.service';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';

@Processor('reporting-queue')
export class ReportingProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const { tenantId, campaignId, eventType, providerMessageId, requestId, timestamp } = job.data;

    return this.contextStore.run({ requestId, timestamp, tenantId }, async () => {
      this.logger.customLog(
        'info',
        'reporting-service',
        'ReportingProcessor.process',
        `Processing stats rollup event for campaign ${campaignId}: ${eventType}`,
        { providerMessageId }
      );

      // Webhook Idempotency/Deduplication check
      try {
        await this.prisma.processedWebhook.create({
          data: {
            tenantId,
            providerMessageId,
            eventType,
          },
        });
      } catch (err: any) {
        this.logger.customLog(
          'warn',
          'reporting-service',
          'ReportingProcessor.process',
          `Duplicate webhook event discarded: ${providerMessageId} - ${eventType}`
        );
        return { status: 'duplicate_ignored' };
      }

      // Increment campaign statistics atomically
      const updateData: any = {};
      if (eventType === 'sent') {
        updateData.sentCount = { increment: 1 };
      } else if (eventType === 'delivered') {
        updateData.deliveredCount = { increment: 1 };
      } else if (eventType === 'opened') {
        updateData.openedCount = { increment: 1 };
      } else if (eventType === 'clicked') {
        updateData.clickedCount = { increment: 1 };
      } else if (eventType === 'bounced') {
        updateData.bouncedCount = { increment: 1 };
      } else if (eventType === 'failed') {
        updateData.failedCount = { increment: 1 };
      } else if (eventType === 'unsubscribed') {
        updateData.unsubscribedCount = { increment: 1 };
      }

      await this.prisma.campaignStats.upsert({
        where: {
          tenantId_campaignId: {
            tenantId,
            campaignId,
          },
        },
        create: {
          tenantId,
          campaignId,
          sentCount: eventType === 'sent' ? 1 : 0,
          deliveredCount: eventType === 'delivered' ? 1 : 0,
          openedCount: eventType === 'opened' ? 1 : 0,
          clickedCount: eventType === 'clicked' ? 1 : 0,
          bouncedCount: eventType === 'bounced' ? 1 : 0,
          failedCount: eventType === 'failed' ? 1 : 0,
          unsubscribedCount: eventType === 'unsubscribed' ? 1 : 0,
        },
        update: updateData,
      });

      this.logger.customLog(
        'info',
        'reporting-service',
        'ReportingProcessor.process',
        `Campaign stats updated for: ${campaignId}`
      );
    });
  }
}
