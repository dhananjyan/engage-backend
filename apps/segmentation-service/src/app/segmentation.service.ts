import { Injectable, NotFoundException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { SegmentCreateDto, ListSegmentsQueryDto, ListMembersQueryDto } from '@engage-backend/dto';
import { CommonLogger } from '@engage-backend/common';
import { IngestionQueryClient } from './ingestion-query.client';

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

@Injectable()
export class SegmentationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestionClient: IngestionQueryClient,
    private readonly logger: CommonLogger,
  ) { }

  async createSegment(tenantId: string, dto: SegmentCreateDto) {
    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.createSegment',
      `Creating segment: ${dto.name}`,
      { tenantId }
    );

    validateFilterDefinition(dto.filterDefinition);

    return this.prisma.segment.create({
      data: {
        tenantId,
        name: dto.name,
        description: dto.description || null,
        filterDefinition: dto.filterDefinition,
      },
    });
  }

  async listSegments(tenantId: string, query: ListSegmentsQueryDto) {
    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.listSegments',
      `Listing segments`,
      { tenantId }
    );

    const page = query.page || 1;
    let limit = query.limit || 20;
    limit = Math.min(limit, 100);
    const skip = (page - 1) * limit;

    return this.prisma.segment.findMany({
      where: { tenantId },
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSegment(tenantId: string, id: string) {
    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.getSegment',
      `Fetching segment: ${id}`,
      { tenantId }
    );

    const segment = await this.prisma.segment.findFirst({
      where: { id, tenantId },
    });

    if (!segment) {
      throw new NotFoundException(`Segment with ID ${id} not found`);
    }

    return segment;
  }

  async getSegmentMembers(tenantId: string, id: string, query: ListMembersQueryDto): Promise<string[]> {
    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.getSegmentMembers',
      `Forwarding segment members evaluation: ${id}`,
      { tenantId }
    );

    const segment = await this.getSegment(tenantId, id);
    console.log('Evaluating segment members for segment:', segment?.filterDefinition);
    try {
      const response = await this.ingestionClient.evaluateFilter(
        segment.filterDefinition as Record<string, any>,
        query.page,
        query.limit
      );

      // Update segment lastEvaluatedAt field only on success
      await this.prisma.segment.update({
        where: { id },
        data: { lastEvaluatedAt: new Date() },
      });

      return response.userIds;
    } catch (err: any) {
      this.logger.customLog(
        'error',
        'segmentation-service',
        'SegmentationService.getSegmentMembers',
        `Downstream evaluation failed: ${err.message}`
      );
      throw new ServiceUnavailableException('membership evaluation is not yet available');
    }
  }
}
