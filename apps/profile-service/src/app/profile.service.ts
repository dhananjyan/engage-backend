import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { ListUsersQueryDto, UpdateConsentDto, CreateProfileDto } from '@engage-backend/dto';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';
import { ProfileUpsertService } from './profile-upsert.service';

@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,

    private readonly profileUpsertService: ProfileUpsertService,
  ) { }

  async listProfiles(tenantId: string, query: ListUsersQueryDto) {
    this.logger.customLog(
      'info',
      'profile-service',
      'ProfileService.listProfiles',
      `Listing profiles with query: ${JSON.stringify(query)}`,
      { tenantId }
    );

    const page = query.page || 1;
    let limit = query.limit || 20;
    // Strict ceiling limit mapping to prevent large unbounded queries
    limit = Math.min(limit, 100);
    const skip = (page - 1) * limit;

    const where: any = { tenantId };
    if (query.email && query.email.trim()) {
      where.email = query.email.trim();
    }
    if (query.externalUserId && query.externalUserId.trim()) {
      where.externalUserId = query.externalUserId.trim();
    }
    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      where.OR = [
        { externalUserId: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
        { name: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term, mode: 'insensitive' } },
      ];
    }

    const profiles = await this.prisma.profile.findMany({
      where,
      skip,
      take: limit,
    });

    // Map null attributes predictably to {} to avoid client parsing inconsistencies
    return profiles.map((p) => ({
      ...p,
      attributes: p.attributes || {},
    }));
  }

  async getProfile(tenantId: string, id: string) {
    this.logger.customLog(
      'info',
      'profile-service',
      'ProfileService.getProfile',
      `Fetching detailed profile: ${id}`,
      { tenantId }
    );

    const profile = await this.prisma.profile.findFirst({
      where: { id, tenantId },
    });

    if (!profile) {
      throw new NotFoundException(`Profile with id ${id} not found`);
    }

    // let events = [];
    // let errorMetadata: any = null;

    // try {
    //   const ingestionBaseUrl = process.env.INGESTION_SERVICE_URL || 'http://localhost:3001';
    //   const ingestionUrl = `${ingestionBaseUrl}/engage/ingestion/v1/events?userId=${externalUserId}`;
    //   const timeoutMs = Number(process.env.INGESTION_SERVICE_TIMEOUT_MS) || 5000;

    //   this.logger.customLog(
    //     'info',
    //     'profile-service',
    //     'ProfileService.getProfile',
    //     `Calling ingestion-service: ${ingestionUrl} (timeout: ${timeoutMs}ms)`,
    //     { tenantId, userId: externalUserId }
    //   );

    //   const res = await firstValueFrom(
    //     this.httpClient.get(ingestionUrl, { timeout: timeoutMs })
    //   );
    //   events = res.data || [];
    // } catch (err: any) {
    //   this.logger.customLog(
    //     'error',
    //     'profile-service',
    //     'ProfileService.getProfile',
    //     `Failed to retrieve events from ingestion-service: ${err.message}`,
    //     { tenantId, userId: externalUserId }
    //   );

    //   errorMetadata = {
    //     eventHistoryError: {
    //       code: 'INGESTION_UNAVAILABLE',
    //       message: `Ingestion service unreachable or timed out: ${err.message}`,
    //     },
    //   };
    // }

    return {
      ...profile,
      attributes: profile.attributes || {},
      // events,
      // ...(errorMetadata && { _metadata: errorMetadata }),
    };
  }

  async updateConsent(tenantId: string, externalUserId: string, dto: UpdateConsentDto) {
    this.logger.customLog(
      'info',
      'profile-service',
      'ProfileService.updateConsent',
      `Updating channel consent for user: ${externalUserId} (${dto.channel} -> ${dto.status})`,
      { tenantId }
    );

    const profile = await this.prisma.profile.findFirst({
      where: { externalUserId, tenantId },
    });
    if (!profile) {
      throw new NotFoundException(`Profile with externalUserId ${externalUserId} not found`);
    }
    const userId = profile.id;

    return this.prisma.consent.upsert({
      where: {
        tenantId_userId_channel: {
          tenantId,
          userId,
          channel: dto.channel,
        },
      },
      create: {
        tenantId,
        userId,
        channel: dto.channel,
        status: dto.status,
        updatedReason: dto.updatedReason,
      },
      update: {
        status: dto.status,
        updatedReason: dto.updatedReason,
      },
    });
  }

  async getConsent(tenantId: string, id: string, channel?: string) {
    this.logger.customLog(
      'info',
      'profile-service',
      'ProfileService.getConsent',
      `Fetching consent details for user: ${id}${channel ? ` (channel: ${channel})` : ''}`,
      { tenantId }
    );

    const profile = await this.prisma.profile.findFirst({
      where: { id, tenantId },
    });
    if (!profile) {
      throw new NotFoundException(`Profile with id ${id} not found`);
    }
    const userId = profile.id;

    if (channel) {
      const record = await this.prisma.consent.findFirst({
        where: { tenantId, userId, channel },
      });
      return record ? [record] : [];
    }

    return this.prisma.consent.findMany({
      where: { tenantId, userId },
    });
  }

  async createProfile(tenantId: string, dto: CreateProfileDto) {
    this.logger.customLog(
      'info',
      'profile-service',
      'ProfileService.createProfile',
      `Creating new profile for userId: ${dto.userId}`,
      { tenantId }
    );

    const result = await this.profileUpsertService.upsertFromEvent({
      tenantId,
      userId: dto.externalUserId || dto.userId,
      eventName: 'profile_create',
      properties: {
        email: dto.email,
        name: dto.name,
        plan: dto.plan,
        attributes: dto.attributes,
      },
    });

    return result.profile;
  }
}
