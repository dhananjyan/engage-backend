import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable } from '@nestjs/common';
import { RequestContextStore, CommonLogger } from '@engage-backend/common';
import { ReservedEventName } from '@engage-backend/dto';
import { ProfileUpsertService } from './profile-upsert.service';
import { ProfileService } from './profile.service';

@Processor('profile-events')
@Injectable()
export class ProfileEventsProcessor extends WorkerHost {
  constructor(
    private readonly profileUpsertService: ProfileUpsertService,
    private readonly profileService: ProfileService,
    private readonly contextStore: RequestContextStore,
    private readonly logger: CommonLogger,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const { tenantId, userId, eventName, properties, requestId, timestamp } = job.data;

    return this.contextStore.run({ requestId, timestamp, tenantId }, async () => {
      this.logger.customLog(
        'info',
        'profile-service',
        'ProfileEventsProcessor.process',
        `Processing profile event: ${eventName} for user: ${userId} (job: ${job.id})`,
        { tenantId, userId, eventName }
      );

      if (
        eventName === ReservedEventName.PROFILE_CREATE ||
        eventName === ReservedEventName.PROFILE_UPDATE
      ) {
        return this.profileUpsertService.upsertFromEvent(job.data);
      }

      if (eventName === ReservedEventName.CONSENT_UPDATE) {
        return this.profileService.updateConsent(tenantId, userId, properties);
      }

      this.logger.customLog(
        'warn',
        'profile-service',
        'ProfileEventsProcessor.process',
        `Unrecognized reserved event name: ${eventName}`,
        { tenantId, userId, eventName }
      );
    });
  }
}
