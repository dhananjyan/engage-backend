import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { CreateTemplateDto, ListTemplatesQueryDto, UpdateTemplateDto } from '@engage-backend/dto';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class TemplateProxyService {
  constructor(
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly configService: ConfigService,
  ) {}

  async forwardCreateTemplate(body: CreateTemplateDto): Promise<any> {
    const url = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/templates`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'TemplateProxyService.forwardCreateTemplate',
      'Forwarding template creation request to template-service'
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }

  async forwardListTemplates(query: ListTemplatesQueryDto): Promise<any> {
    const url = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/templates`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'TemplateProxyService.forwardListTemplates',
      'Forwarding list templates query to template-service'
    );
    return firstValueFrom(this.httpClient.get(url, { params: query }));
  }

  async forwardUpdateTemplate(id: string, body: UpdateTemplateDto): Promise<any> {
    const url = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/templates/${id}`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'TemplateProxyService.forwardUpdateTemplate',
      `Forwarding update template for ID ${id} to template-service`
    );
    return firstValueFrom(this.httpClient.put(url, body));
  }

  async forwardGetVersions(id: string): Promise<any> {
    const url = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/templates/${id}/versions`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'TemplateProxyService.forwardGetVersions',
      `Forwarding template versions query for ID ${id} to template-service`
    );
    return firstValueFrom(this.httpClient.get(url));
  }

  async forwardSubmitTemplate(id: string): Promise<any> {
    const url = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/templates/${id}/submit`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'TemplateProxyService.forwardSubmitTemplate',
      `Forwarding submit template for ID ${id} to template-service`
    );
    return firstValueFrom(this.httpClient.post(url, {}));
  }

  async forwardGetDraft(id: string): Promise<any> {
    const url = `${this.configService.get<string>('TEMPLATE_SERVICE_URL')}/engage/template/v1/templates/${id}/draft`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'TemplateProxyService.forwardGetDraft',
      `Forwarding template draft query for ID ${id} to template-service`
    );
    return firstValueFrom(this.httpClient.get(url));
  }
}
