import { Injectable, BadRequestException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from './prisma.service';
import { EventIngestDto, AttributeIngestDto } from '@engage-backend/dto';
import { RequestContextStore, CommonLogger, HttpClientService } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class IngestionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contextStore: RequestContextStore,
    private readonly logger: CommonLogger,
    private readonly httpClient: HttpClientService,
    @InjectQueue('csv-import-queue') private readonly csvQueue: Queue,
  ) { }

  async createEvent(tenantId: string, dto: EventIngestDto) {
    const limitBytes = Number(process.env.MAX_EVENT_PAYLOAD_BYTES) || 51200; // Default 50KB
    const sizeBytes = Buffer.byteLength(JSON.stringify(dto));
    if (sizeBytes > limitBytes) {
      throw new PayloadTooLargeException(`Payload size limit exceeded: Maximum allowed is ${limitBytes} bytes`);
    }

    await this.ensureProfileExists(tenantId, dto.userId);

    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.createEvent',
      `Ingesting event: ${dto.eventName}`,
      { tenantId, userId: dto.userId }
    );

    return this.prisma.event.create({
      data: {
        tenantId,
        userId: dto.userId,
        eventName: dto.eventName,
        source: dto.source,
        occurredAt: new Date(dto.occurredAt),
        properties: dto.properties || {},
      },
    });
  }

  async createAttributes(tenantId: string, dto: AttributeIngestDto) {
    const limitBytes = Number(process.env.MAX_ATTRIBUTES_PAYLOAD_BYTES) || 51200; // Default 50KB
    const sizeBytes = Buffer.byteLength(JSON.stringify(dto));
    if (sizeBytes > limitBytes) {
      throw new PayloadTooLargeException(`Payload size limit exceeded: Maximum allowed is ${limitBytes} bytes`);
    }

    await this.ensureProfileExists(tenantId, dto.userId, dto.attributes);

    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.createAttributes',
      `Updating user attributes`,
      { tenantId, userId: dto.userId }
    );

    const { userId, attributes } = dto;
    for (const [key, value] of Object.entries(attributes)) {
      await this.prisma.attribute.upsert({
        where: {
          tenantId_userId_key: {
            tenantId,
            userId,
            key,
          },
        },
        create: {
          tenantId,
          userId,
          key,
          value: typeof value === 'object' ? JSON.stringify(value) : value !== null ? String(value) : null,
        },
        update: {
          value: typeof value === 'object' ? JSON.stringify(value) : value !== null ? String(value) : null,
        },
      });
    }

    return { success: true };
  }

  async ensureProfileExists(tenantId: string, userId: string, initialAttributes?: Record<string, any>) {
    const profileBaseUrl = process.env.PROFILE_SERVICE_URL || 'http://localhost:3002';
    const checkUrl = `${profileBaseUrl}/engage/profile/v1/users/${userId}`;

    this.logger.customLog("info", "ingestion-service", 'IngestionService.ensureProfileExists', "")
    try {
      await firstValueFrom(this.httpClient.get(checkUrl));
    } catch (err: any) {
      if (err.response?.status === 404) {
        const createUrl = `${profileBaseUrl}/engage/profile/v1/users`;

        const email = initialAttributes?.email || null;
        const name = initialAttributes?.name || null;
        const plan = initialAttributes?.plan || null;
        const externalUserId = initialAttributes?.externalUserId || userId;

        const attributes: Record<string, any> = { ...initialAttributes };
        delete attributes.email;
        delete attributes.name;
        delete attributes.plan;
        delete attributes.externalUserId;

        await firstValueFrom(
          this.httpClient.post(createUrl, {
            userId,
            externalUserId,
            email,
            name,
            plan,
            attributes,
          })
        );
      } else {
        this.logger.customLog(
          'error',
          'ingestion-service',
          'IngestionService.ensureProfileExists',
          `Failed to check profile existence: ${err.message}`,
          { tenantId }
        );
      }
    }
  }

  async getEvents(tenantId: string, userId: string, page = 1, limit = 20) {
    limit = Math.min(limit, 100);
    const skip = (page - 1) * limit;

    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.getEvents',
      `Fetching events list for user: ${userId} (page: ${page}, limit: ${limit})`,
      { tenantId, userId }
    );

    return this.prisma.event.findMany({
      where: {
        tenantId,
        userId,
      },
      skip,
      take: limit,
      orderBy: {
        occurredAt: 'desc',
      },
    });
  }

  async createImportJob(tenantId: string, fileName: string, csvContent: string) {
    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.createImportJob',
      `Creating CSV import job: ${fileName}`,
      { tenantId }
    );

    const job = await this.prisma.importJob.create({
      data: {
        tenantId,
        fileName,
        status: 'pending',
      },
    });

    const context = this.contextStore.get();
    await this.csvQueue.add('csv-import-job', {
      importJobId: job.id,
      tenantId,
      csvContent,
      requestId: context?.requestId || 'N/A',
      timestamp: context?.timestamp || new Date().toISOString(),
    });

    return job;
  }

  async getImportStatus(tenantId: string, importId: string) {
    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.getImportStatus',
      `Checking import status for: ${importId}`,
      { tenantId }
    );

    const job = await this.prisma.importJob.findFirst({
      where: {
        id: importId,
        tenantId,
      },
    });

    if (!job) {
      throw new NotFoundException(`Import job with ID ${importId} not found`);
    }

    return job;
  }
}
