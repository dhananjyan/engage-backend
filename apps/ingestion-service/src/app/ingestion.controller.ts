import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  UseInterceptors,
  UploadedFile,
  UseGuards,
  Req,
  Query,
  BadRequestException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IngestionService } from './ingestion.service';
import { EventIngestDto, AttributeIngestDto, EvaluateSegmentDto } from '@engage-backend/dto';
import { TenantGuard, InternalAuthGuard } from '@engage-backend/common';

@Controller('engage/ingestion/v1')
export class IngestionController {
  constructor(private readonly ingestionService: IngestionService) { }

  @Post('events')
  @UseGuards(TenantGuard)
  async ingestEvent(@Req() req: any, @Body() dto: EventIngestDto) {
    return this.ingestionService.createEvent(req.tenantId, dto);
  }

  @Post('attributes')
  @UseGuards(TenantGuard)
  async ingestAttributes(@Req() req: any, @Body() dto: AttributeIngestDto) {
    return this.ingestionService.createAttributes(req.tenantId, dto);
  }

  @Post('import/csv')
  @UseGuards(TenantGuard)
  @UseInterceptors(FileInterceptor('file'))
  async uploadCsv(@Req() req: any, @UploadedFile() file: any) {
    if (!file) {
      throw new BadRequestException('CSV file is required under form-data key "file"');
    }

    const limitBytes = Number(process.env.MAX_CSV_IMPORT_SIZE_BYTES) || 10485760; // Default 10MB
    if (file.size > limitBytes) {
      throw new PayloadTooLargeException(`CSV file size limit exceeded: Maximum allowed is ${limitBytes} bytes`);
    }

    const csvContent = file.buffer.toString('utf-8');
    return this.ingestionService.createImportJob(req.tenantId, file.originalname, csvContent);
  }

  @Get(['import', 'import/jobs'])
  @UseGuards(TenantGuard)
  async listImportJobs(
    @Req() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 20;
    return this.ingestionService.listImportJobs(req.tenantId, pageNum, limitNum);
  }

  @Get('import/:importId/status')
  @UseGuards(TenantGuard)
  async getStatus(@Req() req: any, @Param('importId') importId: string) {
    return this.ingestionService.getImportStatus(req.tenantId, importId);
  }

  @Get('events')
  @UseGuards(TenantGuard, InternalAuthGuard)
  async getEventsInternal(
    @Req() req: any,
    @Query('userId') userId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 20;
    return this.ingestionService.getEvents(req.tenantId, userId, pageNum, limitNum);
  }

  @Post('segments/evaluate')
  @UseGuards(TenantGuard, InternalAuthGuard)
  async evaluateSegment(@Req() req: any, @Body() dto: EvaluateSegmentDto) {
    return this.ingestionService.evaluateSegment(req.tenantId, dto);
  }

  @Get('system-events')
  @UseGuards(InternalAuthGuard)
  async getSystemEvents() {
    return { events: this.ingestionService.getSystemEventNames() };
  }
}
