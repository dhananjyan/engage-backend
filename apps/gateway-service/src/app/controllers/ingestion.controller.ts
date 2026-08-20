import { Controller, Post, Get, Body, Param, Req, Res, UseGuards, UseInterceptors, UploadedFile, BadRequestException, Query } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiConsumes, ApiBody, ApiBearerAuth, ApiHeader, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { IngestionProxyService } from '../proxies/ingestion-proxy.service';
import { GatewayAuthGuard } from '../gateway-auth.guard';
import { IngestEventDto, IngestAttributesDto, ImportIdParamDto } from '@engage-backend/dto';

@ApiTags('Ingestion')
@ApiBearerAuth()
@ApiHeader({ name: 'x-api-key', description: 'SDK Api Key (Alternative to JWT)', required: false })
@Controller('engage/ingestion/v1')
@UseGuards(GatewayAuthGuard)
export class IngestionGatewayController {
  constructor(private readonly proxyService: IngestionProxyService) {}

  @Post('events')
  @ApiOperation({ summary: 'Ingest single event', description: 'Receives and stores a single user event payload. Rejects payloads exceeding MAX_EVENT_PAYLOAD_BYTES with HTTP 413.' })
  async ingestEvent(@Res() res: Response, @Body() dto: IngestEventDto) {
    const result = await this.proxyService.forwardEvent(dto);
    return res.status(result.status).json(result.data);
  }

  @Post('attributes')
  @ApiOperation({ summary: 'Ingest user attributes', description: 'Upserts denormalized user attribute mappings. Rejects payloads exceeding MAX_ATTRIBUTES_PAYLOAD_BYTES with HTTP 413.' })
  async ingestAttributes(@Res() res: Response, @Body() dto: IngestAttributesDto) {
    const result = await this.proxyService.forwardAttributes(dto);
    return res.status(result.status).json(result.data);
  }

  @Post('import/csv')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Import CSV bulk upload', description: 'Enqueues CSV bulk parsing to BullMQ background worker immediately. Rejects files exceeding MAX_CSV_IMPORT_SIZE_BYTES with HTTP 413.' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  async uploadCsv(@Res() res: Response, @UploadedFile() file: any) {
    if (!file) {
      throw new BadRequestException('CSV file is required under form-data key "file"');
    }
    const isCsv = file.mimetype === 'text/csv' || file.originalname?.endsWith('.csv');
    if (!isCsv) {
      throw new BadRequestException('Invalid file type: Only CSV files are allowed');
    }
    const result = await this.proxyService.forwardCsvImport(file);
    return res.status(result.status).json(result.data);
  }

  @Get('import/:importId/status')
  @ApiOperation({ summary: 'Get CSV import job status', description: 'Checks status and row progress counts of the enqueued import job.' })
  async getStatus(@Res() res: Response, @Param() params: ImportIdParamDto) {
    const result = await this.proxyService.forwardImportStatus(params.importId);
    return res.status(result.status).json(result.data);
  }

  @Get('events')
  @ApiOperation({ summary: 'List user events list', description: 'Lists event history for a specific user. Supports offset pagination defaults page=1, limit=20 (strictly capped at 100).' })
  @ApiQuery({ name: 'userId', description: 'Target user UUID to fetch events for', required: true })
  @ApiQuery({ name: 'page', description: 'Pagination page offset', required: false, example: 1 })
  @ApiQuery({ name: 'limit', description: 'Number of records per page (max 100)', required: false, example: 20 })
  async getEvents(
    @Res() res: Response,
    @Query('userId') userId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (!userId) {
      throw new BadRequestException('userId query parameter is required');
    }
    const result = await this.proxyService.forwardGetEvents(userId, page, limit);
    return res.status(result.status).json(result.data);
  }
}
