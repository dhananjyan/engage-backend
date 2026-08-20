import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { CreateSegmentDto, ListSegmentsQueryDto } from '@engage-backend/dto';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class SegmentationProxyService {
  constructor(
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly configService: ConfigService,
  ) {}

  async forwardCreateSegment(body: CreateSegmentDto): Promise<any> {
    const url = `${this.configService.get<string>('SEGMENTATION_SERVICE_URL')}/engage/segmentation/v1/segments`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'SegmentationProxyService.forwardCreateSegment',
      'Forwarding create segment query to segmentation-service'
    );
    return firstValueFrom(this.httpClient.post(url, body));
  }

  async forwardListSegments(query: ListSegmentsQueryDto): Promise<any> {
    const url = `${this.configService.get<string>('SEGMENTATION_SERVICE_URL')}/engage/segmentation/v1/segments`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'SegmentationProxyService.forwardListSegments',
      'Forwarding list segments query to segmentation-service'
    );
    return firstValueFrom(this.httpClient.get(url, { params: query }));
  }

  async forwardGetSegment(id: string): Promise<any> {
    const url = `${this.configService.get<string>('SEGMENTATION_SERVICE_URL')}/engage/segmentation/v1/segments/${id}`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'SegmentationProxyService.forwardGetSegment',
      `Forwarding segment fetch for ID ${id} to segmentation-service`
    );
    return firstValueFrom(this.httpClient.get(url));
  }
}
