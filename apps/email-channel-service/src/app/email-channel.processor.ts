import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { PrismaService } from './prisma.service';
import { SendGridProvider, SesProvider } from './providers';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';

@Processor('email-channel-queue')
export class EmailChannelProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sendgrid: SendGridProvider,
    private readonly ses: SesProvider,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
    @InjectQueue('reporting-queue') private readonly reportingQueue: Queue,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const { campaignId, userId, tenantId, recipient, subject, body, requestId, timestamp } = job.data;

    return this.contextStore.run({ requestId, timestamp, tenantId }, async () => {
      this.logger.customLog(
        'info',
        'email-channel-service',
        'EmailChannelProcessor.process',
        `Processing send job to ${recipient} for campaign ${campaignId}`
      );

      let providerName = 'sendgrid';
      let messageId = '';
      let status = 'sent';
      let errorDetail: string | null = null;

      try {
        // 1. Try SendGrid primary
        const result = await this.sendgrid.send(recipient, subject, body);
        messageId = result.providerMessageId;
        providerName = result.providerName;
      } catch (sgErr: any) {
        this.logger.customLog(
          'warn',
          'email-channel-service',
          'EmailChannelProcessor.process',
          `SendGrid send failed, attempting fallback to SES: ${sgErr.message}`,
          { recipient }
        );

        try {
          // 2. Try SES fallback
          const result = await this.ses.send(recipient, subject, body);
          messageId = result.providerMessageId;
          providerName = result.providerName;
        } catch (sesErr: any) {
          this.logger.customLog(
            'error',
            'email-channel-service',
            'EmailChannelProcessor.process',
            `SES fallback also failed: ${sesErr.message}`,
            { recipient }
          );
          status = 'failed';
          errorDetail = `SendGrid error: ${sgErr.message}. SES error: ${sesErr.message}`;
        }
      }

      // 3. Write log entry
      await this.prisma.deliveryLog.create({
        data: {
          tenantId,
          campaignId,
          userId,
          status,
          provider: providerName,
          providerMessageId: messageId || null,
          errorDetail,
          eventAt: new Date(),
        },
      });

      // 4. Enqueue event for reporting rollup
      const context = this.contextStore.get();
      await this.reportingQueue.add('stats-event-job', {
        tenantId,
        campaignId,
        eventType: status, // 'sent' | 'failed'
        providerMessageId: messageId || `err-${Math.random().toString(36).substring(2, 7)}`,
        requestId: context?.requestId || 'N/A',
        timestamp: context?.timestamp || new Date().toISOString(),
      });

      this.logger.customLog(
        'info',
        'email-channel-service',
        'EmailChannelProcessor.process',
        `Completed send job. Status: ${status}, Provider: ${providerName}`
      );
    });
  }
}
