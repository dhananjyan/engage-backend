import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { UpdateConsentDto, ListUsersQueryDto } from '@engage-backend/dto';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class ProfileProxyService {
  constructor(
    private readonly httpClient: HttpClientService,
    private readonly logger: CommonLogger,
    private readonly configService: ConfigService,
  ) {}

  async forwardListUsers(query: ListUsersQueryDto): Promise<any> {
    const url = `${this.configService.get<string>('PROFILE_SERVICE_URL')}/engage/profile/v1/users`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'ProfileProxyService.forwardListUsers',
      'Forwarding users list query to profile-service'
    );
    return firstValueFrom(this.httpClient.get(url, { params: query }));
  }

  async forwardGetUser(userId: string): Promise<any> {
    const url = `${this.configService.get<string>('PROFILE_SERVICE_URL')}/engage/profile/v1/users/${userId}`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'ProfileProxyService.forwardGetUser',
      `Forwarding user fetch for ID ${userId} to profile-service`
    );
    return firstValueFrom(this.httpClient.get(url));
  }

  async forwardUpdateConsent(userId: string, body: UpdateConsentDto): Promise<any> {
    const url = `${this.configService.get<string>('PROFILE_SERVICE_URL')}/engage/profile/v1/users/${userId}/consent`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'ProfileProxyService.forwardUpdateConsent',
      `Forwarding consent update for user ID ${userId} to profile-service`
    );
    return firstValueFrom(this.httpClient.patch(url, body));
  }

  async forwardGetConsent(userId: string, channel?: string): Promise<any> {
    const url = `${this.configService.get<string>('PROFILE_SERVICE_URL')}/engage/profile/v1/users/${userId}/consent`;
    this.logger.customLog(
      'info',
      'gateway-service',
      'ProfileProxyService.forwardGetConsent',
      `Forwarding consent fetch for user ID ${userId} to profile-service`
    );
    return firstValueFrom(this.httpClient.get(url, { params: channel ? { channel } : {} }));
  }
}
