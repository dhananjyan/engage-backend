import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { IngestEventDto, IngestAttributesDto } from '@engage-backend/dto';
import { firstValueFrom } from 'rxjs';
import FormData = require('form-data');

@Injectable()
export class IngestionProxyService {
  constructor(
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly configService: ConfigService,
  ) {}

  async forwardEvent(body: IngestEventDto): Promise<any> {
    const url = `${this.configService.get<string>('INGESTION_SERVICE_URL')}/engage/ingestion/v1/events`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'IngestionProxyService.forwardEvent',
      'Forwarding event to ingestion-service'
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }

  async forwardAttributes(body: IngestAttributesDto): Promise<any> {
    const url = `${this.configService.get<string>('INGESTION_SERVICE_URL')}/engage/ingestion/v1/attributes`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'IngestionProxyService.forwardAttributes',
      'Forwarding attributes to ingestion-service'
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }

  async forwardCsvImport(file: any): Promise<any> {
    const url = `${this.configService.get<string>('INGESTION_SERVICE_URL')}/engage/ingestion/v1/import/csv`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'IngestionProxyService.forwardCsvImport',
      'Forwarding CSV import multipart file to ingestion-service'
    );
    const form = new FormData();
    form.append('file', file.buffer, {
      filename: file.originalname,
      contentType: file.mimetype,
    });
    return firstValueFrom(
      this.httpClient.post(url, form, {
        headers: {
          ...form.getHeaders(),
        },
      })
    );
  }

  async forwardListImportJobs(page?: string, limit?: string): Promise<any> {
    const url = `${this.configService.get<string>('INGESTION_SERVICE_URL')}/engage/ingestion/v1/import`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'IngestionProxyService.forwardListImportJobs',
      `Forwarding list import jobs query (page: ${page}, limit: ${limit}) to ingestion-service`
    );
    const params: any = {};
    if (page) params.page = page;
    if (limit) params.limit = limit;
    return firstValueFrom(this.httpClient.get(url, { params }));
  }

  async forwardImportStatus(importId: string): Promise<any> {
    const url = `${this.configService.get<string>('INGESTION_SERVICE_URL')}/engage/ingestion/v1/import/${importId}/status`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'IngestionProxyService.forwardImportStatus',
      `Forwarding import status fetch for id: ${importId} to ingestion-service`
    );
    return firstValueFrom(this.httpClient.get(url));
  }

  async forwardGetEvents(userId?: string, page?: string, limit?: string): Promise<any> {
    const url = `${this.configService.get<string>('INGESTION_SERVICE_URL')}/engage/ingestion/v1/events`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'IngestionProxyService.forwardGetEvents',
      `Forwarding events query${userId ? ` for userId: ${userId}` : ''} (page: ${page}, limit: ${limit}) to ingestion-service`
    );
    const params: any = {};
    if (userId) params.userId = userId;
    if (page) params.page = page;
    if (limit) params.limit = limit;
    return firstValueFrom(this.httpClient.get(url, { params }));
  }
}
