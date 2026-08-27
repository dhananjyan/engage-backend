import { Controller, Post, Get, Put, Param, Body, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { TemplateProxyService } from '../proxies/template-proxy.service';
import { GatewayAuthGuard } from '../gateway-auth.guard';
import { CreateTemplateDto, ListTemplatesQueryDto, UpdateTemplateDto, TemplateIdParamDto } from '@engage-backend/dto';

@ApiTags('Template')
@ApiBearerAuth()
@Controller('engage/template/v1')
@UseGuards(GatewayAuthGuard)
export class TemplateGatewayController {
  constructor(private readonly proxyService: TemplateProxyService) {}

  @Post('templates')
  @ApiOperation({ summary: 'Create template draft', description: 'Creates a new message template as a draft (version number: null). Validates the template body against the specific channel schema.' })
  async createTemplate(@Res() res: Response, @Body() dto: CreateTemplateDto) {
    const result = await this.proxyService.forwardCreateTemplate(dto);
    return res.status(result.status).json(result.data);
  }

  @Get('templates')
  @ApiOperation({ summary: 'List and paginate templates', description: 'Retrieves all template definitions scoped by tenant ID. Supports filtering by channel.' })
  async listTemplates(@Res() res: Response, @Query() query: ListTemplatesQueryDto) {
    const result = await this.proxyService.forwardListTemplates(query);
    return res.status(result.status).json(result.data);
  }

  @Put('templates/:id')
  @ApiOperation({ summary: 'Update template draft', description: 'Modifies the active template draft in-place. If no draft exists (only published history), creates a new draft seeded from the latest published version.' })
  async updateTemplate(
    @Res() res: Response,
    @Param() params: TemplateIdParamDto,
    @Body() dto: UpdateTemplateDto
  ) {
    const result = await this.proxyService.forwardUpdateTemplate(params.id, dto);
    return res.status(result.status).json(result.data);
  }

  @Get('templates/:id/versions')
  @ApiOperation({ summary: 'List published template versions', description: 'Retrieves the history of all published versions of a template, sorted newest first.' })
  async getVersions(@Res() res: Response, @Param() params: TemplateIdParamDto) {
    const result = await this.proxyService.forwardGetVersions(params.id);
    return res.status(result.status).json(result.data);
  }

  @Post('templates/:id/submit')
  @ApiOperation({ summary: 'Publish template draft', description: 'Publishes the active template draft. Assigns the next sequential version number and updates the current active template version pointer.' })
  async submitTemplate(@Res() res: Response, @Param() params: TemplateIdParamDto) {
    const result = await this.proxyService.forwardSubmitTemplate(params.id);
    return res.status(result.status).json(result.data);
  }

  @Get('templates/:id/draft')
  @ApiOperation({ summary: 'Get active template draft', description: 'Retrieves the current active draft version details for a template.' })
  async getDraft(@Res() res: Response, @Param() params: TemplateIdParamDto) {
    const result = await this.proxyService.forwardGetDraft(params.id);
    return res.status(result.status).json(result.data);
  }
}
