import { Controller, Post, Get, Param, Body, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { CampaignProxyService } from '../proxies/campaign-proxy.service';
import { GatewayAuthGuard } from '../gateway-auth.guard';
import { CreateCampaignDto, CampaignIdParamDto, TestSendDto, ScheduleCampaignDto, CreateSuppressionDto } from '@engage-backend/dto';

@ApiTags('Campaign')
@ApiBearerAuth()
@Controller('engage/campaign/v1')
@UseGuards(GatewayAuthGuard)
export class CampaignGatewayController {
  constructor(private readonly proxyService: CampaignProxyService) {}

  @Post('campaigns')
  @ApiOperation({ summary: 'Create campaign definition', description: 'Creates a campaign definition, pinning the current published template version ID.' })
  async createCampaign(@Res() res: Response, @Body() dto: CreateCampaignDto) {
    const result = await this.proxyService.forwardCreateCampaign(dto);
    return res.status(result.status).json(result.data);
  }

  @Get('campaigns/:id')
  @ApiOperation({ summary: 'Get campaign details', description: 'Fetches metadata and execution status for a specific campaign ID.' })
  async getCampaign(@Res() res: Response, @Param() params: CampaignIdParamDto) {
    const result = await this.proxyService.forwardGetCampaign(params.id);
    return res.status(result.status).json(result.data);
  }

  @Post('campaigns/:id/test-send')
  @ApiOperation({ summary: 'Trigger campaign test send', description: 'Runs a full delivery pipeline validation and preview send for a single target recipient userId. Returns HTTP 409 if excluded.' })
  async testSend(
    @Res() res: Response,
    @Param() params: CampaignIdParamDto,
    @Body() dto: TestSendDto
  ) {
    const result = await this.proxyService.forwardTestSend(params.id, dto);
    return res.status(result.status).json(result.data);
  }

  @Post('campaigns/:id/schedule')
  @ApiOperation({ summary: 'Schedule campaign execution', description: 'Schedules a delayed campaign send via BullMQ. Cancels and overwrites any existing pending schedule.' })
  async scheduleCampaign(
    @Res() res: Response,
    @Param() params: CampaignIdParamDto,
    @Body() dto: ScheduleCampaignDto
  ) {
    const result = await this.proxyService.forwardSchedule(params.id, dto);
    return res.status(result.status).json(result.data);
  }

  @Post('suppressions')
  @ApiOperation({ summary: 'Create manual suppression', description: 'Registers a channel-specific or global manual suppression override to exclude a recipient from deliveries.' })
  async createSuppression(@Res() res: Response, @Body() dto: CreateSuppressionDto) {
    const result = await this.proxyService.forwardCreateSuppression(dto);
    return res.status(result.status).json(result.data);
  }
}
