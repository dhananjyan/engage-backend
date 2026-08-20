import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { SegmentCreateDto } from '@engage-backend/dto';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';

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

    return this.prisma.segment.create({
      data: {
        tenantId,
        name: dto.name,
        description: dto.description || null,
        filterDefinition: dto.filterDefinition,
      },
    });
  }

  async listSegments(tenantId: string) {
    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.listSegments',
      `Listing segments`,
      { tenantId }
    );
    return this.prisma.segment.findMany({
      where: { tenantId },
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

  async getSegmentMembers(tenantId: string, id: string): Promise<string[]> {
    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.getSegmentMembers',
      `Evaluating segment members: ${id}`,
      { tenantId }
    );

    const segment = await this.getSegment(tenantId, id);

    // Call profile-service to get all profiles
    let profiles: any[] = [];
    try {
      const profileServiceUrl = `${process.env.PROFILE_SERVICE_URL}/engage/profile/v1/users`;
      const res = await firstValueFrom(this.httpClient.get(profileServiceUrl));
      profiles = res.data || [];
    } catch (err: any) {
      this.logger.customLog(
        'error',
        'segmentation-service',
        'SegmentationService.getSegmentMembers',
        `Failed to retrieve profiles from profile-service: ${err.message}`
      );
      throw new Error(`Profile service unavailable: ${err.message}`);
    }

    // Filter profiles in-memory using evaluateRuleTree
    const matchedProfileIds = profiles
      .filter((profile) => evaluateRuleTree(profile, segment.filterDefinition))
      .map((profile) => profile.id);

    // Update segment lastEvaluatedAt field
    await this.prisma.segment.update({
      where: { id },
      data: { lastEvaluatedAt: new Date() },
    });

    this.logger.customLog(
      'info',
      'segmentation-service',
      'SegmentationService.getSegmentMembers',
      `Segment ${id} resolved to ${matchedProfileIds.length} members`,
      { tenantId }
    );

    return matchedProfileIds;
  }
}
