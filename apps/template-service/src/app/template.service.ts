import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { TemplateCreateDto } from '@engage-backend/dto';
import { CommonLogger } from '@engage-backend/common';

@Injectable()
export class TemplateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: CommonLogger,
  ) {}

  async createTemplate(tenantId: string, dto: TemplateCreateDto) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.createTemplate',
      `Creating template: ${dto.name}`,
      { tenantId }
    );

    return this.prisma.$transaction(async (tx) => {
      // 1. Create template base
      const template = await tx.template.create({
        data: {
          tenantId,
          name: dto.name,
          channel: dto.channel,
        },
      });

      // 2. Create version 1
      const version = await tx.templateVersion.create({
        data: {
          tenantId,
          templateId: template.id,
          versionNumber: 1,
          subject: dto.subject || null,
          body: dto.body,
        },
      });

      // 3. Update template with current version ID
      return tx.template.update({
        where: { id: template.id },
        data: { currentVersionId: version.id },
      });
    });
  }

  async listTemplates(tenantId: string) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.listTemplates',
      `Listing templates`,
      { tenantId }
    );
    return this.prisma.template.findMany({
      where: { tenantId },
    });
  }

  async getTemplate(tenantId: string, id: string) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.getTemplate',
      `Fetching template detail: ${id}`,
      { tenantId }
    );

    const template = await this.prisma.template.findFirst({
      where: { id, tenantId },
    });

    if (!template) {
      throw new NotFoundException(`Template with ID ${id} not found`);
    }

    return template;
  }

  async updateTemplate(tenantId: string, id: string, dto: TemplateCreateDto) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.updateTemplate',
      `Creating new template version for: ${id}`,
      { tenantId }
    );

    return this.prisma.$transaction(async (tx) => {
      const template = await tx.template.findFirst({
        where: { id, tenantId },
      });

      if (!template) {
        throw new NotFoundException(`Template with ID ${id} not found`);
      }

      // Fetch the latest version number
      const latestVersion = await tx.templateVersion.findFirst({
        where: { templateId: id, tenantId },
        orderBy: { versionNumber: 'desc' },
      });

      const nextVersionNumber = (latestVersion?.versionNumber || 0) + 1;

      // Create new version
      const newVersion = await tx.templateVersion.create({
        data: {
          tenantId,
          templateId: id,
          versionNumber: nextVersionNumber,
          subject: dto.subject || null,
          body: dto.body,
        },
      });

      // Update current version mapping
      return tx.template.update({
        where: { id },
        data: { currentVersionId: newVersion.id },
      });
    });
  }

  async getVersions(tenantId: string, templateId: string) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.getVersions',
      `Listing versions for template: ${templateId}`,
      { tenantId }
    );
    
    // Validate template exists
    await this.getTemplate(tenantId, templateId);

    return this.prisma.templateVersion.findMany({
      where: { templateId, tenantId },
      orderBy: { versionNumber: 'desc' },
    });
  }

  async getVersion(tenantId: string, templateId: string, versionNumber: number) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.getVersion',
      `Fetching version ${versionNumber} for template: ${templateId}`,
      { tenantId }
    );

    const version = await this.prisma.templateVersion.findFirst({
      where: {
        templateId,
        versionNumber,
        tenantId,
      },
    });

    if (!version) {
      throw new NotFoundException(`Template version ${versionNumber} not found for template ${templateId}`);
    }

    return version;
  }
}
