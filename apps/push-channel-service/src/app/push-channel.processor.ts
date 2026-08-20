import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { PrismaService } from './prisma.service';
import { FcmProvider, ApnsProvider } from './providers';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';

@Processor('push-channel-queue')
export class PushChannelProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fcm: FcmProvider,
    private readonly apns: ApnsProvider,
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
        'push-channel-service',
        'PushChannelProcessor.process',
        `Processing send job to ${recipient} for campaign ${campaignId}`
      );

      let providerName = 'fcm';
      let messageId = '';
      let status = 'sent';
      let errorDetail: string | null = null;

      try {
        const result = await this.fcm.send(recipient, subject, body);
        messageId = result.providerMessageId;
        providerName = result.providerName;
      } catch (fcmErr: any) {
        this.logger.customLog(
          'warn',
          'push-channel-service',
          'PushChannelProcessor.process',
          `FCM send failed, attempting fallback to APNs: ${fcmErr.message}`,
          { recipient }
        );

        try {
          const result = await this.apns.send(recipient, subject, body);
          messageId = result.providerMessageId;
          providerName = result.providerName;
        } catch (apnsErr: any) {
          this.logger.customLog(
            'error',
            'push-channel-service',
            'PushChannelProcessor.process',
            `APNs fallback also failed: ${apnsErr.message}`,
            { recipient }
          );
          status = 'failed';
          errorDetail = `FCM error: ${fcmErr.message}. APNs error: ${apnsErr.message}`;
        }
      }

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
        'push-channel-service',
        'PushChannelProcessor.process',
        `Completed send job. Status: ${status}, Provider: ${providerName}`
      );
    });
  }
}
