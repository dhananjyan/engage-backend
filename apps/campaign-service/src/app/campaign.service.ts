import { Injectable, BadRequestException, NotFoundException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from './prisma.service';
import { CampaignCreateDto, CampaignScheduleDto, CampaignTestSendDto, SuppressionCreateDto } from '@engage-backend/dto';
import { HttpClientService, CommonLogger, RequestContextStore } from '@engage-backend/common';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class CampaignService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
    private readonly configService: ConfigService,
    @InjectQueue('email-channel-queue') private readonly emailQueue: Queue,
    @InjectQueue('push-channel-queue') private readonly pushQueue: Queue,
    @InjectQueue('campaign-scheduler-queue') private readonly schedulerQueue: Queue,
  ) {}

  async createCampaign(tenantId: string, dto: CampaignCreateDto) {
    this.logger.customLog(
      'info',
      'campaign-service',
      'CampaignService.createCampaign',
      `Creating campaign: ${dto.name}`,
      { tenantId }
    );

    // Fetch the template to pin the current version ID
    let template: any;
    try {
      const templateServiceUrl = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/templates/${dto.templateId}`;
      const res = await firstValueFrom(this.httpClient.get(templateServiceUrl));
      template = res.data;
    } catch (err: any) {
      throw new BadRequestException(`Invalid template ID: ${err.message}`);
    }

    if (!template.currentVersionId) {
      throw new BadRequestException(`Template does not have a current version configured`);
    }

    return this.prisma.campaign.create({
      data: {
        tenantId,
        name: dto.name,
        channel: dto.channel,
        segmentId: dto.segmentId,
        templateId: dto.templateId,
        templateVersionId: template.currentVersionId,
        status: 'draft',
      },
    });
  }

  async getCampaign(tenantId: string, id: string) {
    this.logger.customLog(
      'info',
      'campaign-service',
      'CampaignService.getCampaign',
      `Fetching campaign: ${id}`,
      { tenantId }
    );

    const campaign = await this.prisma.campaign.findFirst({
      where: { id, tenantId },
    });

    if (!campaign) {
      throw new NotFoundException(`Campaign with ID ${id} not found`);
    }

    return campaign;
  }

  async testSend(tenantId: string, id: string, dto: CampaignTestSendDto) {
    this.logger.customLog(
      'info',
      'campaign-service',
      'CampaignService.testSend',
      `Triggering test send for campaign: ${id} to user: ${dto.userId}`,
      { tenantId }
    );

    const campaign = await this.getCampaign(tenantId, id);

    // 1. Check local suppression
    const isSuppressed = await this.isUserSuppressed(tenantId, dto.userId, campaign.channel);
    if (isSuppressed) {
      throw new ConflictException('Recipient is excluded by manual suppression.');
    }

    // 2. Fetch single user attributes and consent from the mirror
    let attributes: Record<string, string> = {};
    try {
      const ingestionUrl = `${this.configService.get<string>('INGESTION_SERVICE_URL')}/engage/ingestion/v1/attributes/bulk-fetch`;
      const res = await firstValueFrom(
        this.httpClient.post(ingestionUrl, {
          userIds: [dto.userId],
          keys: ['email', 'pushToken', 'name', 'plan', `__consent.${campaign.channel}`],
        })
      );

      const result = res.data?.results?.[0];
      if (result) {
        attributes = result.attributes || {};
      }
    } catch (err: any) {
      throw new ServiceUnavailableException(`bulk personalization and consent fetch is not yet available: ${err.message}`);
    }

    // 3. Consent check
    const consentVal = attributes[`__consent.${campaign.channel}`];
    if (consentVal === 'opted_out' || consentVal === 'bounced') {
      throw new ConflictException(`Recipient is excluded by consent configuration: ${consentVal}`);
    }

    // 4. Render template version content
    let renderedSubject: string | undefined;
    let renderedBody: Record<string, any> = {};

    try {
      const templateContext = {
        ...attributes,
        user: attributes,
        attributes: attributes,
      };

      const templateServiceUrl = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/versions/${campaign.templateVersionId}/render`;
      const renderRes = await firstValueFrom(
        this.httpClient.post(templateServiceUrl, { context: templateContext })
      );

      renderedSubject = renderRes.data.subject;
      renderedBody = renderRes.data.body;
    } catch (err: any) {
      throw new BadRequestException(`Failed to render template content: ${err.message}`);
    }

    // 5. Enqueue job
    const queue = campaign.channel === 'email' ? this.emailQueue : this.pushQueue;
    const context = this.contextStore.get();
    const recipient = campaign.channel === 'email' ? attributes.email : attributes.pushToken || 'mock-push-token';

    if (!recipient) {
      throw new BadRequestException(`Target recipient details are missing on profile attributes.`);
    }

    await queue.add('test-send-job', {
      campaignId: campaign.id,
      userId: dto.userId,
      tenantId,
      recipient,
      subject: renderedSubject,
      body: renderedBody,
      requestId: context?.requestId || 'N/A',
      timestamp: context?.timestamp || new Date().toISOString(),
    });

    return { success: true };
  }

  async scheduleCampaign(tenantId: string, id: string, dto: CampaignScheduleDto) {
    this.logger.customLog(
      'info',
      'campaign-service',
      'CampaignService.scheduleCampaign',
      `Scheduling campaign: ${id} at: ${dto.runAt}`,
      { tenantId }
    );

    const campaign = await this.getCampaign(tenantId, id);

    // Cancel existing pending schedule first if present
    const existingSchedule = await this.prisma.schedule.findFirst({
      where: { campaignId: id, tenantId, executed: false },
    });

    if (existingSchedule) {
      if (existingSchedule.bullmqJobId) {
        try {
          const job = await this.schedulerQueue.getJob(existingSchedule.bullmqJobId);
          if (job) {
            await job.remove();
          }
        } catch (err: any) {
          this.logger.customLog(
            'warn',
            'campaign-service',
            'CampaignService.scheduleCampaign',
            `Could not cancel BullMQ delayed job ${existingSchedule.bullmqJobId}: ${err.message}`
          );
        }
      }

      await this.prisma.schedule.delete({
        where: { id: existingSchedule.id },
      });
    }

    const runDate = new Date(dto.runAt);
    const now = new Date();
    const delay = runDate.getTime() - now.getTime();

    // Create new Schedule record
    const newSchedule = await this.prisma.schedule.create({
      data: {
        tenantId,
        campaignId: id,
        runAt: runDate,
        executed: false,
      },
    });

    // Update campaign state
    await this.prisma.campaign.update({
      where: { id },
      data: { status: 'scheduled', scheduledAt: runDate },
    });

    if (delay <= 0) {
      // Execute immediately async via BullMQ by enqueuing with delay 0
      const job = await this.schedulerQueue.add(
        'campaign-run-job',
        {
          tenantId,
          campaignId: id,
          scheduleId: newSchedule.id,
          requestId: this.contextStore.getRequestId() || `sched-${Date.now()}`,
        },
        { delay: 0 }
      );

      await this.prisma.schedule.update({
        where: { id: newSchedule.id },
        data: { bullmqJobId: job.id },
      });
    } else {
      // Enqueue standard delayed job
      const job = await this.schedulerQueue.add(
        'campaign-run-job',
        {
          tenantId,
          campaignId: id,
          scheduleId: newSchedule.id,
          requestId: this.contextStore.getRequestId() || `sched-${Date.now()}`,
        },
        { delay }
      );

      await this.prisma.schedule.update({
        where: { id: newSchedule.id },
        data: { bullmqJobId: job.id },
      });
    }

    return { status: 'scheduled', runAt: runDate };
  }

  async createSuppression(tenantId: string, dto: SuppressionCreateDto) {
    this.logger.customLog(
      'info',
      'campaign-service',
      'CampaignService.createSuppression',
      `Creating suppression: user=${dto.userId} channel=${dto.channel}`,
      { tenantId }
    );

    return this.prisma.suppression.create({
      data: {
        tenantId,
        userId: dto.userId,
        channel: dto.channel,
        reason: dto.reason,
        suppressedManually: true,
      },
    });
  }

  async isUserSuppressed(tenantId: string, userId: string, channel: string): Promise<boolean> {
    const suppression = await this.prisma.suppression.findFirst({
      where: {
        tenantId,
        userId,
        OR: [
          { channel: channel },
          { channel: 'global' },
          { channel: null },
        ],
      },
    });

    if (suppression) {
      this.logger.customLog(
        'warn',
        'campaign-service',
        'CampaignService.isUserSuppressed',
        `User ${userId} is suppressed locally: ${suppression.reason}`
      );
      return true;
    }

    return false;
  }

  async executeCampaignSend(tenantId: string, id: string) {
    const campaign = await this.prisma.campaign.findFirst({ where: { id, tenantId } });
    if (!campaign) return;

    this.logger.customLog(
      'info',
      'campaign-service',
      'CampaignService.executeCampaignSend',
      `Starting sending orchestration for campaign: ${id}`,
      { tenantId }
    );

    await this.prisma.campaign.update({
      where: { id },
      data: { status: 'sending' },
    });

    try {
      // 1. Resolve audience via iterative pagination
      const segmentationServiceUrl = this.configService.get<string>('SEGMENTATION_SERVICE_URL');
      let page = 1;
      const limit = 100;
      let hasMore = true;
      const memberIds: string[] = [];

      while (hasMore) {
        try {
          const segmentUrl = `${segmentationServiceUrl}/engage/segmentation/v1/segments/${campaign.segmentId}/members?page=${page}&limit=${limit}`;
          const segmentRes = await firstValueFrom(this.httpClient.get(segmentUrl));
          const pageMemberIds: string[] = segmentRes.data || [];
          memberIds.push(...pageMemberIds);

          if (pageMemberIds.length < limit) {
            hasMore = false;
          } else {
            page++;
          }
        } catch (err: any) {
          throw new ServiceUnavailableException(`membership evaluation is not yet available: ${err.message}`);
        }
      }

      if (memberIds.length === 0) {
        throw new BadRequestException('No audience members matched for segment.');
      }

      // 2. Personalization & Consent Bulk Fetch
      let bulkResults: any[] = [];
      const ingestionServiceUrl = this.configService.get<string>('INGESTION_SERVICE_URL');
      try {
        const bulkRes = await firstValueFrom(
          this.httpClient.post(`${ingestionServiceUrl}/engage/ingestion/v1/attributes/bulk-fetch`, {
            userIds: memberIds,
            keys: ['email', 'pushToken', 'name', 'plan', `__consent.${campaign.channel}`],
          })
        );
        bulkResults = bulkRes.data?.results || [];
      } catch (err: any) {
        throw new ServiceUnavailableException(`bulk personalization and consent fetch is not yet available: ${err.message}`);
      }

      const attributesMap = new Map<string, Record<string, string>>();
      for (const item of bulkResults) {
        if (item.userId && item.attributes) {
          attributesMap.set(item.userId, item.attributes);
        }
      }

      // 3. Local Suppressions query
      const suppressions = await this.prisma.suppression.findMany({
        where: {
          tenantId,
          userId: { in: memberIds },
          OR: [
            { channel: campaign.channel },
            { channel: 'global' },
            { channel: null },
          ],
        },
      });
      const suppressedUserIds = new Set(suppressions.map(s => s.userId));

      // 4. Filtering, rendering, and enqueuing send jobs
      const jobsToSend: any[] = [];
      const templateServiceUrl = this.configService.get<string>('TEMPLATE_SERVICE_URL');

      for (const userId of memberIds) {
        // Precedence: Suppression check
        if (suppressedUserIds.has(userId)) {
          this.logger.customLog(
            'info',
            'campaign-service',
            'CampaignService.executeCampaignSend',
            `User ${userId} excluded by local manual suppression.`
          );
          continue;
        }

        const attrs = attributesMap.get(userId) || {};

        // Consent check
        const consentVal = attrs[`__consent.${campaign.channel}`];
        if (consentVal === 'opted_out' || consentVal === 'bounced') {
          this.logger.customLog(
            'info',
            'campaign-service',
            'CampaignService.executeCampaignSend',
            `User ${userId} excluded by consent configuration: ${consentVal}`
          );
          continue;
        }

        const recipient = campaign.channel === 'email' ? attrs.email : attrs.pushToken || 'mock-push-token';
        if (!recipient) {
          this.logger.customLog(
            'warn',
            'campaign-service',
            'CampaignService.executeCampaignSend',
            `User ${userId} missing recipient details. Skipping.`
          );
          continue;
        }

        try {
          // Render content
          const templateContext = {
            ...attrs,
            user: attrs,
            attributes: attrs,
          };

          const renderRes = await firstValueFrom(
            this.httpClient.post(
              `${templateServiceUrl}/engage/template/v1/versions/${campaign.templateVersionId}/render`,
              { context: templateContext }
            )
          );

          jobsToSend.push({
            campaignId: campaign.id,
            userId,
            tenantId,
            recipient,
            subject: renderRes.data.subject,
            body: renderRes.data.body,
          });
        } catch (renderErr: any) {
          this.logger.customLog(
            'error',
            'campaign-service',
            'CampaignService.executeCampaignSend',
            `Failed to render content for user ${userId}: ${renderErr.message}`
          );
        }
      }

      if (jobsToSend.length === 0) {
        throw new BadRequestException('No eligible recipients remaining after consent and suppression filtering.');
      }

      // 5. Chunk and enqueue
      const batchSize = this.configService.get<number>('SEND_JOB_BATCH_SIZE') || 100;
      const queue = campaign.channel === 'email' ? this.emailQueue : this.pushQueue;
      const context = this.contextStore.get();

      for (let i = 0; i < jobsToSend.length; i += batchSize) {
        const chunk = jobsToSend.slice(i, i + batchSize);
        await queue.add('campaign-batch-job', {
          batch: chunk,
          requestId: context?.requestId || 'N/A',
          timestamp: context?.timestamp || new Date().toISOString(),
          tenantId,
        });
      }

      await this.prisma.campaign.update({
        where: { id },
        data: { status: 'sent' },
      });

      this.logger.customLog(
        'info',
        'campaign-service',
        'CampaignService.executeCampaignSend',
        `Sending orchestration completed successfully for campaign ${id}. Enqueued ${jobsToSend.length} jobs.`,
        { tenantId }
      );
    } catch (err: any) {
      await this.prisma.campaign.update({
        where: { id },
        data: { status: 'failed' },
      });
      this.logger.customLog(
        'error',
        'campaign-service',
        'CampaignService.executeCampaignSend',
        `Send orchestration failed: ${err.message}`,
        { stack: err.stack, tenantId }
      );
      throw err;
    }
  }
}
