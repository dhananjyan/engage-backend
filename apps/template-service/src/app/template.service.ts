import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { TemplateCreateDto, ListTemplatesQueryDto, RenderVersionDto } from '@engage-backend/dto';
import { CommonLogger } from '@engage-backend/common';

@Injectable()
export class TemplateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: CommonLogger,
  ) {}

  private getAllowedChannels(): string[] {
    const channels = process.env.ALLOWED_CHANNELS || 'email,push,sms,whatsapp,in_app';
    return channels.split(',').map(c => c.trim().toLowerCase());
  }

  private validateTemplateBody(channel: string, body: any, subject?: string) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Body must be a JSON object');
    }

    const lowerChannel = channel.toLowerCase();

    if (lowerChannel === 'email') {
      if (!subject || subject.trim() === '') {
        throw new BadRequestException('Email templates require a subject');
      }
      if (typeof body.html !== 'string' || body.html.trim() === '') {
        throw new BadRequestException('Email body must contain a non-empty html string');
      }
      if (!Array.isArray(body.variables)) {
        throw new BadRequestException('Email body must contain a variables array');
      }
      for (const v of body.variables) {
        if (typeof v !== 'string') {
          throw new BadRequestException('Email body variables must be strings');
        }
      }
      const allowedKeys = ['html', 'variables'];
      const extraKeys = Object.keys(body).filter(k => !allowedKeys.includes(k));
      if (extraKeys.length > 0) {
        throw new BadRequestException(`Email body has forbidden fields: ${extraKeys.join(', ')}`);
      }
    } else if (lowerChannel === 'push') {
      if (subject && subject.trim() !== '') {
        throw new BadRequestException('Push templates must not have a subject');
      }
      if (typeof body.title !== 'string' || body.title.trim() === '') {
        throw new BadRequestException('Push body must contain a non-empty title string');
      }
      if (typeof body.body !== 'string' || body.body.trim() === '') {
        throw new BadRequestException('Push body must contain a non-empty body string');
      }
      if (body.data !== undefined) {
        if (typeof body.data !== 'object' || body.data === null || Array.isArray(body.data)) {
          throw new BadRequestException('Push body data must be a JSON object');
        }
      }
      const allowedKeys = ['title', 'body', 'data'];
      const extraKeys = Object.keys(body).filter(k => !allowedKeys.includes(k));
      if (extraKeys.length > 0) {
        throw new BadRequestException(`Push body has forbidden fields: ${extraKeys.join(', ')}`);
      }
    } else {
      if (Object.keys(body).length === 0) {
        throw new BadRequestException(`Body for channel ${channel} must be a non-empty JSON object`);
      }
    }
  }

  async createTemplate(tenantId: string, dto: TemplateCreateDto) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.createTemplate',
      `Creating template draft: ${dto.name}`,
      { tenantId }
    );

    const allowedChannels = this.getAllowedChannels();
    if (!allowedChannels.includes(dto.channel.toLowerCase())) {
      throw new BadRequestException(`Channel ${dto.channel} is not allowed. Allowed: ${allowedChannels.join(', ')}`);
    }

    this.validateTemplateBody(dto.channel, dto.body, dto.subject);

    return this.prisma.$transaction(async (tx) => {
      const template = await tx.template.create({
        data: {
          tenantId,
          name: dto.name,
          channel: dto.channel.toLowerCase(),
        },
      });

      await tx.templateVersion.create({
        data: {
          tenantId,
          templateId: template.id,
          versionNumber: null,
          status: 'draft',
          subject: dto.subject || null,
          body: dto.body,
        },
      });

      return template;
    });
  }

  async listTemplates(tenantId: string, query: ListTemplatesQueryDto) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.listTemplates',
      `Listing templates`,
      { tenantId }
    );

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = { tenantId };
    if (query.channel) {
      where.channel = query.channel.toLowerCase();
    }

    const [items, total] = await Promise.all([
      this.prisma.template.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.template.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
    };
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
      `Updating template draft or seeding new draft for: ${id}`,
      { tenantId }
    );

    this.validateTemplateBody(dto.channel, dto.body, dto.subject);

    return this.prisma.$transaction(async (tx) => {
      const template = await tx.template.findFirst({
        where: { id, tenantId },
      });

      if (!template) {
        throw new NotFoundException(`Template with ID ${id} not found`);
      }

      if (dto.channel.toLowerCase() !== template.channel) {
        throw new BadRequestException('Template channel cannot be modified after creation');
      }

      // Check if active draft exists
      let draft = await tx.templateVersion.findFirst({
        where: { templateId: id, status: 'draft', tenantId },
      });

      if (draft) {
        // Mutate existing draft in place
        draft = await tx.templateVersion.update({
          where: { id: draft.id },
          data: {
            subject: dto.subject || null,
            body: dto.body,
          },
        });
      } else {
        // Create new draft seeded with contents
        draft = await tx.templateVersion.create({
          data: {
            tenantId,
            templateId: id,
            versionNumber: null,
            status: 'draft',
            subject: dto.subject || null,
            body: dto.body,
          },
        });
      }

      return template;
    });
  }

  async submitTemplate(tenantId: string, id: string) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.submitTemplate',
      `Submitting and publishing active draft for: ${id}`,
      { tenantId }
    );

    return this.prisma.$transaction(async (tx) => {
      // Locking the template row for safe concurrency serialization
      const lockedTemplates = await tx.$queryRawUnsafe<any[]>(
        'SELECT * FROM templates WHERE id = $1::uuid AND tenant_id = $2::uuid FOR UPDATE',
        id,
        tenantId
      );

      if (!lockedTemplates || lockedTemplates.length === 0) {
        throw new NotFoundException(`Template with ID ${id} not found`);
      }

      const draft = await tx.templateVersion.findFirst({
        where: { templateId: id, status: 'draft', tenantId },
      });

      if (!draft) {
        throw new BadRequestException('No active draft exists for this template');
      }

      const latestVersion = await tx.templateVersion.findFirst({
        where: { templateId: id, status: 'published', tenantId },
        orderBy: { versionNumber: 'desc' },
      });

      const nextVersion = (latestVersion?.versionNumber || 0) + 1;

      // Update the draft to published
      const published = await tx.templateVersion.update({
        where: { id: draft.id },
        data: {
          status: 'published',
          versionNumber: nextVersion,
        },
      });

      // Update current version mapping
      return tx.template.update({
        where: { id },
        data: { currentVersionId: published.id },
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

    const template = await this.getTemplate(tenantId, templateId);

    const versions = await this.prisma.templateVersion.findMany({
      where: { templateId, tenantId, status: 'published' },
      orderBy: { versionNumber: 'desc' },
    });

    return versions.map(v => ({
      ...v,
      name: template.name,
      channel: template.channel,
    }));
  }

  async getDraft(tenantId: string, templateId: string) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.getDraft',
      `Fetching active draft for template: ${templateId}`,
      { tenantId }
    );

    const template = await this.getTemplate(tenantId, templateId);

    const draft = await this.prisma.templateVersion.findFirst({
      where: { templateId, tenantId, status: 'draft' },
    });

    if (!draft) {
      throw new NotFoundException(`No active draft exists for template ${templateId}`);
    }

    return {
      ...draft,
      name: template.name,
      channel: template.channel,
    };
  }

  async getVersion(tenantId: string, templateId: string, versionNumber: number) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.getVersion',
      `Fetching version ${versionNumber} for template: ${templateId}`,
      { tenantId }
    );

    const template = await this.getTemplate(tenantId, templateId);

    const version = await this.prisma.templateVersion.findFirst({
      where: {
        templateId,
        versionNumber,
        tenantId,
        status: 'published',
      },
    });

    if (!version) {
      throw new NotFoundException(`Template version ${versionNumber} not found for template ${templateId}`);
    }

    return {
      ...version,
      name: template.name,
      channel: template.channel,
    };
  }

  async renderVersion(tenantId: string, versionId: string, dto: RenderVersionDto) {
    this.logger.customLog(
      'info',
      'template-service',
      'TemplateService.renderVersion',
      `Rendering template version: ${versionId}`,
      { tenantId }
    );

    const version = await this.prisma.templateVersion.findFirst({
      where: { id: versionId, tenantId },
    });

    if (!version) {
      throw new NotFoundException(`Template version with ID ${versionId} not found`);
    }

    const context = dto.context || {};
    const tokens = new Set<string>();

    const resolveDotPath = (path: string, ctx: any): any => {
      const parts = path.split('.');
      let current = ctx;
      for (const part of parts) {
        if (current === null || current === undefined) {
          return undefined;
        }
        current = current[part];
      }
      return current;
    };

    const collectTokens = (node: any) => {
      if (typeof node === 'string') {
        const matches = node.match(/\{\{([^}]+)\}\}/g);
        if (matches) {
          for (const m of matches) {
            const path = m.substring(2, m.length - 2).trim();
            tokens.add(path);
          }
        }
      } else if (typeof node === 'object' && node !== null) {
        for (const value of Object.values(node)) {
          collectTokens(value);
        }
      }
    };

    // Gather from subject and body
    if (version.subject) {
      collectTokens(version.subject);
    }
    collectTokens(version.body);

    // Verify missing variables
    const missing: string[] = [];
    for (const token of tokens) {
      const val = resolveDotPath(token, context);
      if (val === undefined || val === null) {
        missing.push(token);
      }
    }

    if (missing.length > 0) {
      throw new BadRequestException(`Missing required personalization variables: ${missing.join(', ')}`);
    }

    // Substitute
    const substituteTokens = (node: any): any => {
      if (typeof node === 'string') {
        return node.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
          const val = resolveDotPath(path.trim(), context);
          return val !== undefined && val !== null ? String(val) : '';
        });
      } else if (typeof node === 'object' && node !== null) {
        if (Array.isArray(node)) {
          return node.map(item => substituteTokens(item));
        }
        const result: Record<string, any> = {};
        for (const [key, value] of Object.entries(node)) {
          result[key] = substituteTokens(value);
        }
        return result;
      }
      return node;
    };

    const renderedSubject = version.subject ? substituteTokens(version.subject) : undefined;
    const renderedBody = substituteTokens(version.body);

    return {
      ...(renderedSubject !== undefined && { subject: renderedSubject }),
      body: renderedBody,
    };
  }
}

