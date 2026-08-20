import { Controller, Post, Get, Body, Param, UseGuards, Req } from '@nestjs/common';
import { SegmentationService } from './segmentation.service';
import { SegmentCreateDto } from '@engage-backend/dto';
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
  async listSegments(@Req() req: any) {
    return this.segmentationService.listSegments(req.tenantId);
  }

  @Get('segments/:id')
  async getSegment(@Req() req: any, @Param('id') id: string) {
    return this.segmentationService.getSegment(req.tenantId, id);
  }

  @Get('segments/:id/members')
  @UseGuards(InternalAuthGuard)
  async getSegmentMembers(@Req() req: any, @Param('id') id: string) {
    return this.segmentationService.getSegmentMembers(req.tenantId, id);
  }
}
