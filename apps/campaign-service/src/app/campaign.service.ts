import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from './prisma.service';
import { CampaignCreateDto, CampaignScheduleDto, CampaignTestSendDto, SuppressionCreateDto } from '@engage-backend/dto';
import { HttpClientService, CommonLogger, RequestContextStore } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';

function renderTemplate(text: string, vars: Record<string, any>): string {
  if (!text) return '';
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key) => {
    let val = vars[key];
    if (val === undefined && vars.attributes) {
      val = vars.attributes[key];
    }
    return val !== undefined ? String(val) : match;
  });
}

@Injectable()
export class CampaignService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
    @InjectQueue('email-channel-queue') private readonly emailQueue: Queue,
    @InjectQueue('push-channel-queue') private readonly pushQueue: Queue,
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
      const templateServiceUrl = `${process.env.TEMPLATE_SERVICE_URL}/engage/template/v1/templates/${dto.templateId}`;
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

    const isSuppressed = await this.isUserSuppressedOrOptedOut(tenantId, dto.userId, campaign.channel);
    if (isSuppressed) {
      throw new BadRequestException('Recipient is suppressed or has opted out of this channel.');
    }

    let profile: any;
    try {
      const profileUrl = `${process.env.PROFILE_SERVICE_URL}/engage/profile/v1/users/${dto.userId}`;
      const res = await firstValueFrom(this.httpClient.get(profileUrl));
      profile = res.data;
    } catch (err: any) {
      throw new BadRequestException(`Failed to retrieve profile: ${err.message}`);
    }

    let templateVer: any;
    try {
      const templateVerUrl = `${process.env.TEMPLATE_SERVICE_URL}/engage/template/v1/templates/${campaign.templateId}/versions/1`; // fetch base version or pinned version
      // Let's query template-service to get the correct version number
      const templateValUrl = `${process.env.TEMPLATE_SERVICE_URL}/engage/template/v1/templates/${campaign.templateId}/versions/${campaign.templateVersionId}`;
      const res = await firstValueFrom(this.httpClient.get(templateValUrl));
      templateVer = res.data;
    } catch (err: any) {
      throw new BadRequestException(`Failed to retrieve template version: ${err.message}`);
    }

    const renderedBody = renderTemplate(JSON.stringify(templateVer.body), profile);
    const renderedSubject = templateVer.subject ? renderTemplate(templateVer.subject, profile) : undefined;

    const queue = campaign.channel === 'email' ? this.emailQueue : this.pushQueue;
    const context = this.contextStore.get();

    await queue.add('test-send-job', {
      campaignId: campaign.id,
      userId: dto.userId,
      tenantId,
      recipient: campaign.channel === 'email' ? profile.email : profile.pushToken || 'mock-token',
      subject: renderedSubject,
      body: JSON.parse(renderedBody),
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

    const runDate = new Date(dto.runAt);
    const now = new Date();

    if (runDate <= now) {
      // Execute immediately async
      await this.prisma.campaign.update({
        where: { id },
        data: { status: 'scheduled', scheduledAt: runDate },
      });
      // Fire execution
      this.executeCampaignSend(tenantId, id).catch((err) => {
        this.logger.customLog('error', 'campaign-service', 'CampaignService.scheduleCampaign', `Immediate execution failed: ${err.message}`);
      });
      return { status: 'executing_immediately' };
    }

    // Save schedule in DB
    await this.prisma.$transaction([
      this.prisma.campaign.update({
        where: { id },
        data: { status: 'scheduled', scheduledAt: runDate },
      }),
      this.prisma.schedule.create({
        data: {
          tenantId,
          campaignId: id,
          runAt: runDate,
        },
      }),
    ]);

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

  async isUserSuppressedOrOptedOut(tenantId: string, userId: string, channel: string): Promise<boolean> {
    const suppression = await this.prisma.suppression.findFirst({
      where: {
        tenantId,
        userId,
        OR: [
          { channel: channel },
          { channel: 'global' },
        ],
      },
    });

    if (suppression) {
      this.logger.customLog(
        'warn',
        'campaign-service',
        'CampaignService.isUserSuppressedOrOptedOut',
        `User ${userId} is suppressed locally: ${suppression.reason}`
      );
      return true;
    }

    try {
      const consentUrl = `${process.env.PROFILE_SERVICE_URL}/engage/profile/v1/users/${userId}/consent`;
      const res = await firstValueFrom(this.httpClient.get(consentUrl));
      const consents = res.data || [];
      const channelConsent = consents.find((c: any) => c.channel === channel);

      if (channelConsent && channelConsent.status === 'opted_out') {
        this.logger.customLog(
          'warn',
          'campaign-service',
          'CampaignService.isUserSuppressedOrOptedOut',
          `User ${userId} is opted out for channel ${channel}`
        );
        return true;
      }
    } catch (err: any) {
      this.logger.customLog(
        'error',
        'campaign-service',
        'CampaignService.isUserSuppressedOrOptedOut',
        `Consent lookup failed for user ${userId}: ${err.message}`
      );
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
      `Starting sending jobs for campaign: ${id}`,
      { tenantId }
    );

    await this.prisma.campaign.update({
      where: { id },
      data: { status: 'sending' },
    });

    try {
      const segmentUrl = `${process.env.SEGMENTATION_SERVICE_URL}/engage/segmentation/v1/segments/${campaign.segmentId}/members`;
      const segmentRes = await firstValueFrom(this.httpClient.get(segmentUrl));
      const memberIds: string[] = segmentRes.data || [];

      const templateValUrl = `${process.env.TEMPLATE_SERVICE_URL}/engage/template/v1/templates/${campaign.templateId}/versions/${campaign.templateVersionId}`;
      const templateRes = await firstValueFrom(this.httpClient.get(templateValUrl));
      const templateVer = templateRes.data;

      const queue = campaign.channel === 'email' ? this.emailQueue : this.pushQueue;
      const context = this.contextStore.get();

      for (const userId of memberIds) {
        const isSuppressed = await this.isUserSuppressedOrOptedOut(tenantId, userId, campaign.channel);
        if (isSuppressed) continue;

        try {
          const profileUrl = `${process.env.PROFILE_SERVICE_URL}/engage/profile/v1/users/${userId}`;
          const profileRes = await firstValueFrom(this.httpClient.get(profileUrl));
          const profile = profileRes.data;

          const recipient = campaign.channel === 'email' ? profile.email : profile.pushToken || 'mock-push-token';
          if (!recipient) continue;

          const renderedBody = renderTemplate(JSON.stringify(templateVer.body), profile);
          const renderedSubject = templateVer.subject ? renderTemplate(templateVer.subject, profile) : undefined;

          await queue.add('campaign-send-job', {
            campaignId: campaign.id,
            userId,
            tenantId,
            recipient,
            subject: renderedSubject,
            body: JSON.parse(renderedBody),
            requestId: context?.requestId || 'N/A',
            timestamp: context?.timestamp || new Date().toISOString(),
          });
        } catch (profileErr: any) {
          this.logger.customLog(
            'error',
            'campaign-service',
            'CampaignService.executeCampaignSend',
            `Failed to generate send job for user ${userId}: ${profileErr.message}`
          );
        }
      }

      await this.prisma.campaign.update({
        where: { id },
        data: { status: 'sent' },
      });

      this.logger.customLog(
        'info',
        'campaign-service',
        'CampaignService.executeCampaignSend',
        `Send jobs successfully queued for campaign ${id}`,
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
        `Failed to orchestrate campaign send: ${err.message}`,
        { stack: err.stack }
      );
    }
  }
}
