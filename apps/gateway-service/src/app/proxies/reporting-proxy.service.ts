import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class ReportingProxyService {
  constructor(
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly configService: ConfigService,
  ) {}

  async forwardSummary(id: string): Promise<any> {
    const url = `${this.configService.get<string>('REPORTING_SERVICE_URL')}/engage/reporting/v1/campaigns/${id}/summary`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'ReportingProxyService.forwardSummary',
      `Forwarding summary metrics request for ID ${id} to reporting-service`
    );
    return firstValueFrom(this.httpClient.get(url));
  }

  async forwardExport(id: string): Promise<any> {
    const url = `${this.configService.get<string>('REPORTING_SERVICE_URL')}/engage/reporting/v1/campaigns/${id}/export`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'ReportingProxyService.forwardExport',
      `Forwarding export request for ID ${id} to reporting-service as stream`
    );
    return firstValueFrom(this.httpClient.get(url, { responseType: 'stream' }));
  }

  async forwardWebhook(provider: string, body: any): Promise<any> {
    const url = `${this.configService.get<string>('REPORTING_SERVICE_URL')}/engage/reporting/v1/webhooks/${provider}`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'ReportingProxyService.forwardWebhook',
      `Forwarding webhook callback for provider ${provider} to reporting-service`
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }
}
