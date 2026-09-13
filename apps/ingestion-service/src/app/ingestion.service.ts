import { Injectable, BadRequestException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from './prisma.service';
import {
  EventIngestDto,
  AttributeIngestDto,
  EvaluateSegmentDto,
  ReservedEventName,
  ProfileEventPropertiesDto,
  ConsentEventPropertiesDto,
} from '@engage-backend/dto';
import { RequestContextStore, CommonLogger, HttpClientService } from '@engage-backend/common';
import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class IngestionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contextStore: RequestContextStore,
    private readonly logger: CommonLogger,
    private readonly httpClient: HttpClientService,
    private readonly configService: ConfigService,
    @InjectQueue('csv-import-queue') private readonly csvQueue: Queue,
    @InjectQueue('profile-events') private readonly profileEventsQueue: Queue,
  ) { }

  getSystemEventNames(): Record<string, string> {
    const raw = this.configService.get<string>('SYSTEM_EVENT_NAMES') || '{}';
    return JSON.parse(raw);
  }

  private validateReservedEventProperties(eventName: string, properties?: Record<string, any>) {
    if (
      eventName === ReservedEventName.PROFILE_CREATE ||
      eventName === ReservedEventName.PROFILE_UPDATE
    ) {
      if (properties) {
        if (typeof properties !== 'object' || Array.isArray(properties)) {
          throw new BadRequestException('properties must be an object');
        }
        const dto = plainToInstance(ProfileEventPropertiesDto, properties);
        const errors = validateSync(dto, { whitelist: true });
        if (errors.length > 0) {
          const messages = errors.flatMap((e) => Object.values(e.constraints || {}));
          throw new BadRequestException(
            `Invalid properties for ${eventName}: ${messages.join(', ')}`
          );
        }
      }
    } else if (eventName === ReservedEventName.CONSENT_UPDATE) {
      if (!properties || typeof properties !== 'object' || Array.isArray(properties)) {
        throw new BadRequestException('properties must be an object for consent_update event');
      }
      const dto = plainToInstance(ConsentEventPropertiesDto, properties);
      const errors = validateSync(dto, { whitelist: true });
      if (errors.length > 0) {
        const messages = errors.flatMap((e) => Object.values(e.constraints || {}));
        throw new BadRequestException(
          `Invalid properties for ${eventName}: ${messages.join(', ')}`
        );
      }
    }
  }

  async createEvent(tenantId: string, dto: EventIngestDto) {
    const limitBytes = Number(process.env.MAX_EVENT_PAYLOAD_BYTES) || 51200; // Default 50KB
    const sizeBytes = Buffer.byteLength(JSON.stringify(dto));
    if (sizeBytes > limitBytes) {
      throw new PayloadTooLargeException(`Payload size limit exceeded: Maximum allowed is ${limitBytes} bytes`);
    }

    this.validateReservedEventProperties(dto.eventName, dto.properties);

    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.createEvent',
      `Ingesting event: ${dto.eventName}`,
      { tenantId, userId: dto.userId }
    );

    const event = await this.prisma.event.create({
      data: {
        tenantId,
        userId: dto.userId,
        eventName: dto.eventName,
        source: dto.source,
        occurredAt: new Date(dto.occurredAt),
        properties: dto.properties || {},
      },
    });

    const isReserved = Object.values(ReservedEventName).includes(dto.eventName as ReservedEventName);
    if (isReserved) {
      const payload = {
        tenantId,
        userId: dto.userId,
        eventName: dto.eventName,
        properties: dto.properties || {},
        requestId: this.contextStore.getRequestId(),
        timestamp: this.contextStore.getTimestamp() || new Date().toISOString(),
      };

      try {
        await this.profileEventsQueue.add(dto.eventName, payload, {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
        });
      } catch (queueErr: any) {
        this.logger.customLog(
          'error',
          'ingestion-service',
          'IngestionService.createEvent',
          `Failed to enqueue profile event: ${queueErr.message}`,
          { tenantId, userId: dto.userId, eventName: dto.eventName }
        );
      }
    }

    return event;
  }

  async createAttributes(tenantId: string, dto: AttributeIngestDto) {
    const limitBytes = Number(process.env.MAX_ATTRIBUTES_PAYLOAD_BYTES) || 51200; // Default 50KB
    const sizeBytes = Buffer.byteLength(JSON.stringify(dto));
    if (sizeBytes > limitBytes) {
      throw new PayloadTooLargeException(`Payload size limit exceeded: Maximum allowed is ${limitBytes} bytes`);
    }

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

  async getEvents(tenantId: string, userId?: string, page = 1, limit = 20) {
    limit = Math.min(limit, 100);
    const skip = (page - 1) * limit;

    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.getEvents',
      `Fetching events list${userId ? ` for user: ${userId}` : ''} (page: ${page}, limit: ${limit})`,
      { tenantId, userId }
    );

    const where: any = { tenantId };
    if (userId) {
      where.userId = userId;
    }

    return this.prisma.event.findMany({
      where,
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

  async listImportJobs(tenantId: string, page = 1, limit = 20) {
    limit = Math.min(limit, 100);
    const skip = (page - 1) * limit;

    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.listImportJobs',
      `Listing import jobs for tenant: ${tenantId} (page: ${page}, limit: ${limit})`,
      { tenantId }
    );

    return this.prisma.importJob.findMany({
      where: {
        tenantId,
      },
      skip,
      take: limit,
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async evaluateSegment(
    tenantId: string,
    dto: EvaluateSegmentDto
  ): Promise<{ userIds: string[]; totalMatched: number; page: number; limit: number }> {
    validateFilterDefinition(dto.filterDefinition);

    const page = dto.page || 1;
    let limit = dto.limit || 20;
    limit = Math.min(limit, 100);
    const offset = (page - 1) * limit;

    const params: any[] = [tenantId];
    const conditionSql = this.compileNode(dto.filterDefinition, params);

    const baseQuery = `
      FROM (
        SELECT user_id FROM attributes WHERE tenant_id = $1::uuid
        UNION
        SELECT user_id FROM events WHERE tenant_id = $1::uuid
      ) AS u
      WHERE ${conditionSql}
    `;

    const countSql = `SELECT COUNT(DISTINCT u.user_id)::int AS total ${baseQuery}`;

    const startTime = Date.now();

    // Log query shape (placeholders only)
    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.evaluateSegment',
      `Evaluating segment query shape: ${countSql.replace(/\s+/g, ' ').trim()}`
    );

    // Execute count
    const countResult = await this.prisma.$queryRawUnsafe<{ total: number }[]>(countSql, ...params);
    const totalMatched = Number(countResult[0]?.total || 0);

    // Add limit/offset parameters for data query
    params.push(limit);
    const limitIndex = params.length;
    params.push(offset);
    const offsetIndex = params.length;

    const dataSql = `SELECT DISTINCT u.user_id ${baseQuery} ORDER BY u.user_id LIMIT $${limitIndex} OFFSET $${offsetIndex}`;

    // Execute data retrieval
    const dataResult = await this.prisma.$queryRawUnsafe<{ user_id: string }[]>(dataSql, ...params);
    const userIds = dataResult.map((r) => r.user_id);

    const elapsedMs = Date.now() - startTime;
    this.logger.customLog(
      'info',
      'ingestion-service',
      'IngestionService.evaluateSegment',
      `Segment evaluation completed. matchedCount: ${totalMatched}, elapsedMs: ${elapsedMs}`
    );

    return {
      userIds,
      totalMatched,
      page,
      limit,
    };
  }

  private compileNode(node: any, params: any[]): string {
    if ('condition' in node) {
      const conditions = node.rules.map((rule: any) => this.compileNode(rule, params));
      const joinOp = node.condition === 'AND' ? ' AND ' : ' OR ';
      return `(${conditions.join(joinOp)})`;
    }

    const { type } = node;
    if (type === 'attribute') {
      const { field, operator, value } = node;
      const cleanKey = field.startsWith('attributes.') ? field.substring(11) : field;

      params.push(cleanKey);
      const keyParamIndex = params.length;

      params.push(value !== null && value !== undefined ? String(value) : null);
      const valParamIndex = params.length;

      let comparison = '';
      if (operator === 'equals') {
        comparison = `a.value = $${valParamIndex}`;
      } else if (operator === 'not_equals') {
        comparison = `a.value IS DISTINCT FROM $${valParamIndex}`;
      } else if (operator === 'contains') {
        params[valParamIndex - 1] = `%${value}%`;
        comparison = `a.value LIKE $${valParamIndex}`;
      } else if (operator === 'greater_than') {
        comparison = `a.value ~ '^-?[0-9]+(\\.[0-9]+)?$' AND (a.value)::numeric > $${valParamIndex}::numeric`;
      } else if (operator === 'less_than') {
        comparison = `a.value ~ '^-?[0-9]+(\\.[0-9]+)?$' AND (a.value)::numeric < $${valParamIndex}::numeric`;
      }

      return `EXISTS (
        SELECT 1 FROM attributes a
        WHERE a.tenant_id = $1::uuid
          AND a.user_id = u.user_id
          AND a.key = $${keyParamIndex}
          AND (${comparison})
      )`;
    } else if (type === 'event') {
      const { eventName, withinDays, propertyFilters } = node;

      params.push(eventName);
      const eventParamIndex = params.length;

      const cutoffDate = new Date(Date.now() - withinDays * 24 * 60 * 60 * 1000);
      params.push(cutoffDate);
      const dateParamIndex = params.length;

      let propClause = '';
      if (propertyFilters && propertyFilters.length > 0) {
        const filters = propertyFilters.map((f: any) => {
          params.push(f.property);
          const propNameIndex = params.length;

          params.push(f.value !== null && f.value !== undefined ? String(f.value) : null);
          const propValIndex = params.length;

          const op = f.operator;
          if (op === 'equals') {
            return `(e.properties ->> $${propNameIndex}) = $${propValIndex}`;
          } else if (op === 'not_equals') {
            return `(e.properties ->> $${propNameIndex}) IS DISTINCT FROM $${propValIndex}`;
          } else if (op === 'contains') {
            params[propValIndex - 1] = `%${f.value}%`;
            return `(e.properties ->> $${propNameIndex}) LIKE $${propValIndex}`;
          } else if (op === 'greater_than') {
            return `(e.properties ->> $${propNameIndex}) ~ '^-?[0-9]+(\\.[0-9]+)?$' AND ((e.properties ->> $${propNameIndex})::numeric) > $${propValIndex}::numeric`;
          } else if (op === 'less_than') {
            return `(e.properties ->> $${propNameIndex}) ~ '^-?[0-9]+(\\.[0-9]+)?$' AND ((e.properties ->> $${propNameIndex})::numeric) < $${propValIndex}::numeric`;
          }
          return 'TRUE';
        });
        propClause = ` AND (${filters.join(' AND ')})`;
      }

      return `EXISTS (
        SELECT 1 FROM events e
        WHERE e.tenant_id = $1::uuid
          AND e.user_id = u.user_id
          AND e.event_name = $${eventParamIndex}
          AND e.occurred_at >= $${dateParamIndex}
          ${propClause}
      )`;
    }

    return 'TRUE';
  }
}

export function validateFilterDefinition(node: any, depth = 0, context = { leaves: 0 }, path = '$') {
  if (depth > 5) {
    throw new BadRequestException(`Filter definition exceeds maximum allowed nesting depth of 5 at ${path}`);
  }

  if (!node || typeof node !== 'object') {
    throw new BadRequestException(`Invalid node at ${path}: must be an object`);
  }

  // Check logical node condition
  if ('condition' in node) {
    if (node.condition !== 'AND' && node.condition !== 'OR') {
      throw new BadRequestException(
        `Invalid logical condition at ${path}: must be 'AND' or 'OR'`
      );
    }
    if (!Array.isArray(node.rules)) {
      throw new BadRequestException(
        `Missing or invalid rules array at ${path}: rules must be an array`
      );
    }
    if (node.rules.length === 0) {
      throw new BadRequestException(
        `Empty rules array at ${path}: rules must contain at least 1 element`
      );
    }
    node.rules.forEach((rule: any, index: number) => {
      validateFilterDefinition(rule, depth + 1, context, `${path}.rules[${index}]`);
    });
    return;
  }

  // Leaf Node validation
  context.leaves += 1;
  if (context.leaves > 50) {
    throw new BadRequestException(`Filter definition exceeds maximum allowed leaf conditions limit of 50`);
  }

  if (!('type' in node)) {
    throw new BadRequestException(`Missing required key 'type' at leaf condition ${path}`);
  }

  const { type } = node;

  if (type === 'attribute') {
    const requiredKeys = ['field', 'operator', 'value'];
    for (const key of requiredKeys) {
      if (!(key in node)) {
        throw new BadRequestException(
          `Missing required key '${key}' at attribute leaf condition ${path}`
        );
      }
    }

    const { field, operator, value } = node;
    if (typeof field !== 'string' || field.trim() === '') {
      throw new BadRequestException(
        `Invalid field '${field}' at ${path}: must be a non-empty string`
      );
    }

    const allowedOperators = ['equals', 'not_equals', 'contains', 'greater_than', 'less_than'];
    if (!allowedOperators.includes(operator)) {
      throw new BadRequestException(
        `Invalid operator '${operator}' at ${path}: must be one of ${allowedOperators.join(', ')}`
      );
    }

    if (value === null || value === undefined) {
      throw new BadRequestException(
        `Invalid value at ${path}: value cannot be null or undefined`
      );
    }

    // Operator/value type coherence validation
    if (operator === 'greater_than' || operator === 'less_than') {
      if (typeof value !== 'number') {
        throw new BadRequestException(
          `Type mismatch at ${path}: operator '${operator}' requires a number value, but got ${typeof value}`
        );
      }
    } else if (operator === 'contains') {
      if (typeof value !== 'string') {
        throw new BadRequestException(
          `Type mismatch at ${path}: operator 'contains' requires a string value, but got ${typeof value}`
        );
      }
    } else {
      // equals or not_equals
      const valType = typeof value;
      if (valType !== 'string' && valType !== 'number' && valType !== 'boolean') {
        throw new BadRequestException(
          `Type mismatch at ${path}: operator '${operator}' requires string, number, or boolean value`
        );
      }
    }
  } else if (type === 'event') {
    const requiredKeys = ['eventName', 'withinDays'];
    for (const key of requiredKeys) {
      if (!(key in node)) {
        throw new BadRequestException(
          `Missing required key '${key}' at event leaf condition ${path}`
        );
      }
    }

    const { eventName, withinDays, propertyFilters } = node;
    if (typeof eventName !== 'string' || eventName.trim() === '') {
      throw new BadRequestException(
        `Invalid eventName '${eventName}' at ${path}: must be a non-empty string`
      );
    }

    if (typeof withinDays !== 'number' || withinDays <= 0 || !Number.isInteger(withinDays)) {
      throw new BadRequestException(
        `Invalid withinDays '${withinDays}' at ${path}: must be a positive integer`
      );
    }

    if (propertyFilters !== undefined) {
      if (!Array.isArray(propertyFilters)) {
        throw new BadRequestException(
          `Invalid propertyFilters at ${path}: must be an array`
        );
      }
      propertyFilters.forEach((filter, index) => {
        if (!filter || typeof filter !== 'object') {
          throw new BadRequestException(
            `Invalid property filter at ${path}.propertyFilters[${index}]: must be an object`
          );
        }
        const propKeys = ['property', 'operator', 'value'];
        for (const key of propKeys) {
          if (!(key in filter)) {
            throw new BadRequestException(
              `Missing required key '${key}' at property filter ${path}.propertyFilters[${index}]`
            );
          }
        }
        if (typeof filter.property !== 'string' || filter.property.trim() === '') {
          throw new BadRequestException(
            `Invalid property at ${path}.propertyFilters[${index}]: must be a non-empty string`
          );
        }
        if (typeof filter.operator !== 'string' || filter.operator.trim() === '') {
          throw new BadRequestException(
            `Invalid operator at ${path}.propertyFilters[${index}]: must be a non-empty string`
          );
        }
        if (filter.value === null || filter.value === undefined) {
          throw new BadRequestException(
            `Invalid value at ${path}.propertyFilters[${index}]: value cannot be null or undefined`
          );
        }
      });
    }
  } else {
    throw new BadRequestException(`Invalid type '${type}' at ${path}: must be 'attribute' or 'event'`);
  }
}
