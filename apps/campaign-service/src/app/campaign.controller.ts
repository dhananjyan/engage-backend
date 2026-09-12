import { Controller, Post, Get, Body, Param, UseGuards, Req } from '@nestjs/common';
import { CampaignService } from './campaign.service';
import {
  CampaignCreateDto,
  CampaignScheduleDto,
  CampaignTestSendDto,
  SuppressionCreateDto,
  CampaignIdParamDto,
} from '@engage-backend/dto';
import { TenantGuard } from '@engage-backend/common';

@Controller('engage/campaign/v1')
@UseGuards(TenantGuard)
export class CampaignController {
  constructor(private readonly campaignService: CampaignService) {}

  @Post('campaigns')
  async createCampaign(@Req() req: any, @Body() dto: CampaignCreateDto) {
    return this.campaignService.createCampaign(req.tenantId, dto);
  }

  @Get('campaigns/:id')
  async getCampaign(@Req() req: any, @Param() params: CampaignIdParamDto) {
    return this.campaignService.getCampaign(req.tenantId, params.id);
  }

  @Post('campaigns/:id/test-send')
  async testSend(
    @Req() req: any,
    @Param() params: CampaignIdParamDto,
    @Body() dto: CampaignTestSendDto,
  ) {
    return this.campaignService.testSend(req.tenantId, params.id, dto);
  }

  @Post('campaigns/:id/schedule')
  async scheduleCampaign(
    @Req() req: any,
    @Param() params: CampaignIdParamDto,
    @Body() dto: CampaignScheduleDto,
  ) {
    return this.campaignService.scheduleCampaign(req.tenantId, params.id, dto);
  }

  @Post('suppressions')
  async createSuppression(@Req() req: any, @Body() dto: SuppressionCreateDto) {
    return this.campaignService.createSuppression(req.tenantId, dto);
  }
}
