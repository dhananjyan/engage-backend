import { Controller, Post, Get, Put, Body, Param, UseGuards, Req, ParseIntPipe } from '@nestjs/common';
import { TemplateService } from './template.service';
import { TemplateCreateDto } from '@engage-backend/dto';
import { TenantGuard, InternalAuthGuard } from '@engage-backend/common';

@Controller('engage/template/v1')
@UseGuards(TenantGuard)
export class TemplateController {
  constructor(private readonly templateService: TemplateService) {}

  @Post('templates')
  async createTemplate(@Req() req: any, @Body() dto: TemplateCreateDto) {
    return this.templateService.createTemplate(req.tenantId, dto);
  }

  @Get('templates')
  async listTemplates(@Req() req: any) {
    return this.templateService.listTemplates(req.tenantId);
  }

  @Get('templates/:id')
  async getTemplate(@Req() req: any, @Param('id') id: string) {
    return this.templateService.getTemplate(req.tenantId, id);
  }

  @Put('templates/:id')
  async updateTemplate(@Req() req: any, @Param('id') id: string, @Body() dto: TemplateCreateDto) {
    return this.templateService.updateTemplate(req.tenantId, id, dto);
  }

  @Get('templates/:id/versions')
  async getVersions(@Req() req: any, @Param('id') id: string) {
    return this.templateService.getVersions(req.tenantId, id);
  }

  @Get('templates/:id/versions/:versionNumber')
  @UseGuards(InternalAuthGuard)
  async getVersionInternal(
    @Req() req: any,
    @Param('id') id: string,
    @Param('versionNumber', ParseIntPipe) versionNumber: number,
  ) {
    return this.templateService.getVersion(req.tenantId, id, versionNumber);
  }
}
