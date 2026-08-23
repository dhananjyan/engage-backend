import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class IngestionQueryClient {
  constructor(
    private readonly httpClient: HttpClientService,
    private readonly configService: ConfigService,
    private readonly logger: CommonLogger,
  ) {}

  async evaluateFilter(
    filterDefinition: Record<string, any>,
    page?: number,
    limit?: number,
  ): Promise<{ userIds: string[]; totalMatched: number }> {
    const ingestionUrl = this.configService.get<string>('INGESTION_SERVICE_URL');
    const url = `${ingestionUrl}/engage/ingestion/v1/segments/evaluate`;

    this.logger.customLog(
      'info',
      'segmentation-service',
      'IngestionQueryClient.evaluateFilter',
      `Sending segment filter evaluation request to ingestion-service`
    );

    const response = await firstValueFrom(
      this.httpClient.post(url, {
        filterDefinition,
        page,
        limit,
      })
    );

    return {
      userIds: response.data.userIds || [],
      totalMatched: response.data.totalMatched || 0,
    };
  }
}
