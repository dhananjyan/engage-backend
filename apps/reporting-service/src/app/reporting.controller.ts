import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  Req,
  Res,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { Response } from 'express';
import { ReportingService } from './reporting.service';
import { TenantGuard } from '@engage-backend/common';

@Controller('engage/reporting/v1')
export class ReportingController {
  constructor(private readonly reportingService: ReportingService) {}

  @Get('campaigns/:id/summary')
  @UseGuards(TenantGuard)
  async getSummary(@Req() req: any, @Param('id') id: string) {
    return this.reportingService.getSummary(req.tenantId, id);
  }

  @Get('campaigns/:id/export')
  @UseGuards(TenantGuard)
  async exportLogs(
    @Req() req: any,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const csvContent = await this.reportingService.exportCampaignLogs(req.tenantId, id);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=campaign-${id}-logs.csv`);
    return res.status(200).send(csvContent);
  }

  @Post('webhooks/:provider')
  async receiveWebhook(
    @Param('provider') provider: string,
    @Headers('x-webhook-signature') signature: string,
    @Headers('x-tenant-id') tenantId: string,
    @Body() body: any,
  ) {
    if (!tenantId) {
      throw new UnauthorizedException('Tenant context is required');
    }

    const isValid = this.reportingService.validateSignature(provider, signature);
    if (!isValid) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    return this.reportingService.enqueueWebhookEvent(tenantId, provider, body);
  }
}
