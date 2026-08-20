import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { CreateCampaignDto, TestSendDto, ScheduleCampaignDto, CreateSuppressionDto } from '@engage-backend/dto';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class CampaignProxyService {
  constructor(
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly configService: ConfigService,
  ) {}

  async forwardCreateCampaign(body: CreateCampaignDto): Promise<any> {
    const url = `${this.configService.get<string>('CAMPAIGN_SERVICE_URL')}/engage/campaign/v1/campaigns`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'CampaignProxyService.forwardCreateCampaign',
      'Forwarding campaign creation request to campaign-service'
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }

  async forwardGetCampaign(id: string): Promise<any> {
    const url = `${this.configService.get<string>('CAMPAIGN_SERVICE_URL')}/engage/campaign/v1/campaigns/${id}`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'CampaignProxyService.forwardGetCampaign',
      `Forwarding campaign fetch for ID ${id} to campaign-service`
    );
    return firstValueFrom(this.httpClient.get(url));
  }

  async forwardTestSend(id: string, body: TestSendDto): Promise<any> {
    const url = `${this.configService.get<string>('CAMPAIGN_SERVICE_URL')}/engage/campaign/v1/campaigns/${id}/test-send`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'CampaignProxyService.forwardTestSend',
      `Forwarding campaign test-send for ID ${id} to campaign-service`
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }

  async forwardSchedule(id: string, body: ScheduleCampaignDto): Promise<any> {
    const url = `${this.configService.get<string>('CAMPAIGN_SERVICE_URL')}/engage/campaign/v1/campaigns/${id}/schedule`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'CampaignProxyService.forwardSchedule',
      `Forwarding campaign schedule request for ID ${id} to campaign-service`
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }

  async forwardCreateSuppression(body: CreateSuppressionDto): Promise<any> {
    const url = `${this.configService.get<string>('CAMPAIGN_SERVICE_URL')}/engage/campaign/v1/suppressions`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'CampaignProxyService.forwardCreateSuppression',
      'Forwarding suppression creation request to campaign-service'
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }
}
