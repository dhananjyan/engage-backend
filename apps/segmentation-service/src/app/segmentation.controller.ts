import { Controller, Post, Get, Body, Param, Query, UseGuards, Req } from '@nestjs/common';
import { SegmentationService } from './segmentation.service';
import { SegmentCreateDto, ListSegmentsQueryDto, ListMembersQueryDto, SegmentIdParamDto } from '@engage-backend/dto';
import { TenantGuard, InternalAuthGuard } from '@engage-backend/common';

@Controller('engage/segmentation/v1')
@UseGuards(TenantGuard)
export class SegmentationController {
  constructor(private readonly segmentationService: SegmentationService) {}

  @Post('segments')
  async createSegment(@Req() req: any, @Body() dto: SegmentCreateDto) {
    return this.segmentationService.createSegment(req.tenantId, dto);
  }

  @Get('segments')
  async listSegments(@Req() req: any, @Query() query: ListSegmentsQueryDto) {
    return this.segmentationService.listSegments(req.tenantId, query);
  }

  @Get('segments/:id')
  async getSegment(@Req() req: any, @Param() params: SegmentIdParamDto) {
    return this.segmentationService.getSegment(req.tenantId, params.id);
  }

  @Get('segments/:id/members')
  @UseGuards(InternalAuthGuard)
  async getSegmentMembers(
    @Req() req: any,
    @Param() params: SegmentIdParamDto,
    @Query() query: ListMembersQueryDto,
  ) {
    return this.segmentationService.getSegmentMembers(req.tenantId, params.id, query);
  }
}
