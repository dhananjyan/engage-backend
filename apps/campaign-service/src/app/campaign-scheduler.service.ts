import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { CampaignService } from './campaign.service';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';
import { randomUUID } from 'crypto';

@Injectable()
export class CampaignSchedulerService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly campaignService: CampaignService,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => this.pollSchedules(), 10000);
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  async pollSchedules() {
    const requestId = `scheduler-${randomUUID()}`;
    const timestamp = new Date().toISOString();

    await this.contextStore.run({ requestId, timestamp }, async () => {
      try {
        const now = new Date();
        const pendingSchedules = await this.prisma.schedule.findMany({
          where: {
            runAt: { lte: now },
            executed: false,
          },
        });

        if (pendingSchedules.length > 0) {
          this.logger.customLog(
            'info',
            'campaign-service',
            'CampaignSchedulerService.pollSchedules',
            `Found ${pendingSchedules.length} pending campaigns to execute`
          );
        }

        for (const schedule of pendingSchedules) {
          try {
            await this.prisma.schedule.update({
              where: { id: schedule.id },
              data: { executed: true },
            });

            await this.campaignService.executeCampaignSend(schedule.tenantId, schedule.campaignId);
          } catch (execErr: any) {
            this.logger.customLog(
              'error',
              'campaign-service',
              'CampaignSchedulerService.pollSchedules',
              `Failed to execute campaign schedule: ${schedule.id}. Error: ${execErr.message}`
            );
          }
        }
      } catch (err: any) {
        this.logger.customLog(
          'error',
          'campaign-service',
          'CampaignSchedulerService.pollSchedules',
          `Scheduler poll error: ${err.message}`
        );
      }
    });
  }
}
