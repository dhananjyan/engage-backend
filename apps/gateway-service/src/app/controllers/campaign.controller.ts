import { Controller, Post, Get, Param, Body, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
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
  async createCampaign(@Res() res: Response, @Body() dto: CreateCampaignDto) {
    const result = await this.proxyService.forwardCreateCampaign(dto);
    return res.status(result.status).json(result.data);
  }

  @Get('campaigns/:id')
  async getCampaign(@Res() res: Response, @Param() params: CampaignIdParamDto) {
    const result = await this.proxyService.forwardGetCampaign(params.id);
    return res.status(result.status).json(result.data);
  }

  @Post('campaigns/:id/test-send')
  async testSend(
    @Res() res: Response,
    @Param() params: CampaignIdParamDto,
    @Body() dto: TestSendDto
  ) {
    const result = await this.proxyService.forwardTestSend(params.id, dto);
    return res.status(result.status).json(result.data);
  }

  @Post('campaigns/:id/schedule')
  async scheduleCampaign(
    @Res() res: Response,
    @Param() params: CampaignIdParamDto,
    @Body() dto: ScheduleCampaignDto
  ) {
    const result = await this.proxyService.forwardSchedule(params.id, dto);
    return res.status(result.status).json(result.data);
  }

  @Post('suppressions')
  async createSuppression(@Res() res: Response, @Body() dto: CreateSuppressionDto) {
    const result = await this.proxyService.forwardCreateSuppression(dto);
    return res.status(result.status).json(result.data);
  }
}
