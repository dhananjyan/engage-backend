import { Controller, Post, Get, Param, Body, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { SegmentationProxyService } from '../proxies/segmentation-proxy.service';
import { GatewayAuthGuard } from '../gateway-auth.guard';
import { CreateSegmentDto, ListSegmentsQueryDto, SegmentIdParamDto } from '@engage-backend/dto';

@ApiTags('Segmentation')
@ApiBearerAuth()
@Controller('engage/segmentation/v1')
@UseGuards(GatewayAuthGuard)
export class SegmentationGatewayController {
  constructor(private readonly proxyService: SegmentationProxyService) {}

  @Post('segments')
  async createSegment(@Res() res: Response, @Body() dto: CreateSegmentDto) {
    const result = await this.proxyService.forwardCreateSegment(dto);
    return res.status(result.status).json(result.data);
  }

  @Get('segments')
  async listSegments(@Res() res: Response, @Query() query: ListSegmentsQueryDto) {
    const result = await this.proxyService.forwardListSegments(query);
    return res.status(result.status).json(result.data);
  }

  @Get('segments/:id')
  async getSegment(@Res() res: Response, @Param() params: SegmentIdParamDto) {
    const result = await this.proxyService.forwardGetSegment(params.id);
    return res.status(result.status).json(result.data);
  }
}
