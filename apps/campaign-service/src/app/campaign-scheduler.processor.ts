import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Job } from 'bullmq';
import { PrismaService } from './prisma.service';
import { CampaignService } from './campaign.service';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';

@Processor('campaign-scheduler-queue')
@Injectable()
export class CampaignSchedulerProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly campaignService: CampaignService,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const { tenantId, campaignId, scheduleId, requestId } = job.data;
    const timestamp = new Date().toISOString();

    await this.contextStore.run({ requestId, timestamp }, async () => {
      this.logger.customLog(
        'info',
        'campaign-service',
        'CampaignSchedulerProcessor.process',
        `Processing delayed campaign send job for Campaign: ${campaignId}, Schedule: ${scheduleId}`,
        { tenantId }
      );

      try {
        let shouldExecute = false;

        // Perform idempotency check inside transaction
        await this.prisma.$transaction(async (tx) => {
          const schedule = await tx.schedule.findFirst({
            where: { id: scheduleId, tenantId },
          });

          if (schedule && !schedule.executed) {
            shouldExecute = true;
            await tx.schedule.update({
              where: { id: scheduleId },
              data: { executed: true },
            });
          }
        });

        if (!shouldExecute) {
          this.logger.customLog(
            'warn',
            'campaign-service',
            'CampaignSchedulerProcessor.process',
            `Schedule ${scheduleId} is already executed or not found. Skipping send.`
          );
          return;
        }

        await this.campaignService.executeCampaignSend(tenantId, campaignId);
      } catch (err: any) {
        this.logger.customLog(
          'error',
          'campaign-service',
          'CampaignSchedulerProcessor.process',
          `Delayed execution failed: ${err.message}`,
          { stack: err.stack }
        );
        throw err;
      }
    });
  }
}
