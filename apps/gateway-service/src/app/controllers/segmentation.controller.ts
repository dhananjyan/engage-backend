import { Controller, Post, Get, Param, Body, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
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
  @ApiOperation({ summary: 'Create segment definition', description: 'Creates a segment definition with logic rules (AND/OR complexity validated recursively at write time).' })
  async createSegment(@Res() res: Response, @Body() dto: CreateSegmentDto) {
    const result = await this.proxyService.forwardCreateSegment(dto);
    return res.status(result.status).json(result.data);
  }

  @Get('segments')
  @ApiOperation({ summary: 'List and paginate segment definitions', description: 'Retrieves all segment definitions scoped to the tenant. Supports standard page offset pagination.' })
  async listSegments(@Res() res: Response, @Query() query: ListSegmentsQueryDto) {
    const result = await this.proxyService.forwardListSegments(query);
    return res.status(result.status).json(result.data);
  }

  @Get('segments/:id')
  @ApiOperation({ summary: 'Get segment definition details', description: 'Fetches the segment metadata and AND/OR rule tree configurations for a specific segment ID.' })
  async getSegment(@Res() res: Response, @Param() params: SegmentIdParamDto) {
    const result = await this.proxyService.forwardGetSegment(params.id);
    return res.status(result.status).json(result.data);
  }
}
