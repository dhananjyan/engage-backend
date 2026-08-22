import { Injectable, NotFoundException, BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { SegmentCreateDto, ListSegmentsQueryDto, ListMembersQueryDto } from '@engage-backend/dto';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';

export function validateFilterDefinition(node: any, depth = 0, context = { leaves: 0 }, path = '$') {
  if (depth > 5) {
    throw new BadRequestException(`Filter definition exceeds maximum allowed nesting depth of 5 at ${path}`);
  }

  if (!node || typeof node !== 'object') {
    throw new BadRequestException(`Invalid node at ${path}: must be an object`);
  }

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
        `Empty rules array at ${path}: rules cannot be empty`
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

  const requiredKeys = ['field', 'operator', 'value'];
  for (const key of requiredKeys) {
    if (!(key in node)) {
      throw new BadRequestException(
        `Missing required key '${key}' at leaf condition ${path}`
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
    const type = typeof value;
    if (type !== 'string' && type !== 'number' && type !== 'boolean') {
      throw new BadRequestException(
        `Type mismatch at ${path}: operator '${operator}' requires string, number, or boolean value`
      );
    }
  }
}

export function evaluateRuleTree(profile: any, node: any): boolean {
  if (!node) return true;

  if (node.condition === 'AND') {
    if (!Array.isArray(node.rules)) return true;
    return node.rules.every((rule: any) => evaluateRuleTree(profile, rule));
  }

  if (node.condition === 'OR') {
    if (!Array.isArray(node.rules)) return true;
    return node.rules.some((rule: any) => evaluateRuleTree(profile, rule));
  }

  const { field, operator, value } = node;
  if (!field) return true;

  const fieldValue = field.split('.').reduce((obj: any, key: string) => {
    return obj && obj[key] !== undefined ? obj[key] : undefined;
  }, profile);

  if (fieldValue === undefined || fieldValue === null) {
    return false;
  }

  const strFieldValue = String(fieldValue).toLowerCase();
  const strValue = String(value).toLowerCase();

  switch (operator) {
    case 'equals':
      return strFieldValue === strValue;
    case 'not_equals':
      return strFieldValue !== strValue;
    case 'contains':
      return strFieldValue.includes(strValue);
    case 'greater_than':
      return Number(fieldValue) > Number(value);
    case 'less_than':
      return Number(fieldValue) < Number(value);
    default:
      return false;
  }
}

@Injectable()
export class SegmentationService {
  private readonly cache = new Map<string, { value: string[]; expiresAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
  ) {}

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
      `Evaluating segment members: ${id}`,
      { tenantId }
    );

    const page = query.page || 1;
    let limit = query.limit || 20;
    limit = Math.min(limit, 100);
    const skip = (page - 1) * limit;

    const cacheKey = `${tenantId}:${id}:${page}:${limit}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      this.logger.customLog(
        'info',
        'segmentation-service',
        'SegmentationService.getSegmentMembers',
        `Cache hit for segment members: ${id}`,
        { tenantId }
      );
      return cached.value;
    }

    const segment = await this.getSegment(tenantId, id);

    let pageNum = 1;
    const fetchLimit = 100;
    let hasMore = true;
    const allProfiles: any[] = [];
    const maxProfiles = 10000;

    const profileBaseUrl = process.env.PROFILE_SERVICE_URL || 'http://localhost:3002';

    while (hasMore) {
      const url = `${profileBaseUrl}/engage/profile/v1/users?page=${pageNum}&limit=${fetchLimit}`;
      
      let res: any;
      try {
        res = await firstValueFrom(
          this.httpClient.get(url, { timeout: 5000 })
        );
      } catch (err: any) {
        this.logger.customLog(
          'error',
          'segmentation-service',
          'SegmentationService.getSegmentMembers',
          `Failed to retrieve profiles from profile-service: ${err.message}`
        );
        throw new InternalServerErrorException(`Profile service unavailable or timed out: ${err.message}`);
      }

      const profilesPage = res.data || [];
      allProfiles.push(...profilesPage);

      if (allProfiles.length > maxProfiles) {
        throw new InternalServerErrorException(
          `Tenant profile count exceeds maximum supported size for local evaluation (${maxProfiles}).`
        );
      }

      if (profilesPage.length < fetchLimit) {
        hasMore = false;
      } else {
        pageNum++;
      }
    }

    // Filter profiles using evaluateRuleTree
    const matchedProfileIds = allProfiles
      .filter((profile) => evaluateRuleTree(profile, segment.filterDefinition))
      .map((profile) => profile.id);

    // Update segment lastEvaluatedAt field
    await this.prisma.segment.update({
      where: { id },
      data: { lastEvaluatedAt: new Date() },
    });

    const paginatedIds = matchedProfileIds.slice(skip, skip + limit);

    // Save to short-lived cache (5s TTL)
    this.cache.set(cacheKey, {
      value: paginatedIds,
      expiresAt: Date.now() + 5000,
    });

    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.getSegmentMembers',
      `Segment ${id} resolved to ${paginatedIds.length} members out of ${matchedProfileIds.length} total matches`,
      { tenantId }
    );

    return paginatedIds;
  }
}
