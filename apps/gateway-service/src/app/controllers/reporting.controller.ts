import { Controller, Get, Post, Param, Body, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiHeader } from '@nestjs/swagger';
import { ReportingProxyService } from '../proxies/reporting-proxy.service';
import { GatewayAuthGuard } from '../gateway-auth.guard';
import { CampaignIdParamDto } from '@engage-backend/dto';

@ApiTags('Reporting')
@ApiBearerAuth()
@Controller('engage/reporting/v1')
@UseGuards(GatewayAuthGuard)
export class ReportingGatewayController {
  constructor(private readonly proxyService: ReportingProxyService) {}

  @Get('campaigns/:id/summary')
  async getSummary(@Res() res: Response, @Param() params: CampaignIdParamDto) {
    const result = await this.proxyService.forwardSummary(params.id);
    return res.status(result.status).json(result.data);
  }

  @Get('campaigns/:id/export')
  async exportLogs(@Res() res: Response, @Param() params: CampaignIdParamDto) {
    const result = await this.proxyService.forwardExport(params.id);
    res.setHeader('Content-Type', result.headers['content-type'] || 'text/csv');
    if (result.headers['content-disposition']) {
      res.setHeader('Content-Disposition', result.headers['content-disposition']);
    }
    result.data.pipe(res);
  }

  @Post('webhooks/:provider')
  @ApiHeader({ name: 'x-webhook-signature', description: 'Webhook Signature Security Hash', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant Identifier Context', required: true })
  async receiveWebhook(
    @Res() res: Response,
    @Param('provider') provider: string,
    @Body() body: any
  ) {
    const result = await this.proxyService.forwardWebhook(provider, body);
    return res.status(result.status).json(result.data);
  }
}
