import { Controller, Post, Get, Put, Param, Body, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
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
  async createTemplate(@Res() res: Response, @Body() dto: CreateTemplateDto) {
    const result = await this.proxyService.forwardCreateTemplate(dto);
    return res.status(result.status).json(result.data);
  }

  @Get('templates')
  async listTemplates(@Res() res: Response, @Query() query: ListTemplatesQueryDto) {
    const result = await this.proxyService.forwardListTemplates(query);
    return res.status(result.status).json(result.data);
  }

  @Put('templates/:id')
  async updateTemplate(
    @Res() res: Response,
    @Param() params: TemplateIdParamDto,
    @Body() dto: UpdateTemplateDto
  ) {
    const result = await this.proxyService.forwardUpdateTemplate(params.id, dto);
    return res.status(result.status).json(result.data);
  }

  @Get('templates/:id/versions')
  async getVersions(@Res() res: Response, @Param() params: TemplateIdParamDto) {
    const result = await this.proxyService.forwardGetVersions(params.id);
    return res.status(result.status).json(result.data);
  }
}
