import { Test, TestingModule } from '@nestjs/testing';
import { CampaignService } from './campaign.service';
import { PrismaService } from './prisma.service';
import { HttpClientService, CommonLogger, RequestContextStore } from '@engage-backend/common';
import { getQueueToken } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { of, throwError } from 'rxjs';
import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { CampaignChannel } from '@engage-backend/dto';

describe('CampaignService Business Logic', () => {
  let service: CampaignService;
  let prismaMock: any;
  let httpClientMock: any;
  let emailQueueMock: any;
  let pushQueueMock: any;
  let schedulerQueueMock: any;
  let configServiceMock: any;

  beforeEach(async () => {
    prismaMock = {
      campaign: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      suppression: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      schedule: {
        findFirst: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation(async (cb) => {
        return cb(prismaMock);
      }),
    };

    httpClientMock = {
      get: jest.fn(),
      post: jest.fn(),
    };

    emailQueueMock = { add: jest.fn().mockResolvedValue({ id: 'email-job-id' }) };
    pushQueueMock = { add: jest.fn().mockResolvedValue({ id: 'push-job-id' }) };
    schedulerQueueMock = {
      add: jest.fn().mockResolvedValue({ id: 'sched-job-id' }),
      getJob: jest.fn(),
    };

    configServiceMock = {
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'TEMPLATE_SERVICE_URL') return 'http://template-service';
        if (key === 'INGESTION_SERVICE_URL') return 'http://ingestion-service';
        if (key === 'SEGMENTATION_SERVICE_URL') return 'http://segmentation-service';
        if (key === 'SEND_JOB_BATCH_SIZE') return 2; // small chunk size for testing batching math
        return undefined;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: HttpClientService, useValue: httpClientMock },
        { provide: CommonLogger, useValue: { customLog: jest.fn(), log: jest.fn(), error: jest.fn(), warn: jest.fn() } },
        { provide: RequestContextStore, useValue: { get: () => ({ requestId: 'test-urc', timestamp: '2026-08-18T00:00:00Z' }), getRequestId: () => 'test-urc' } },
        { provide: getQueueToken('email-channel-queue'), useValue: emailQueueMock },
        { provide: getQueueToken('push-channel-queue'), useValue: pushQueueMock },
        { provide: getQueueToken('campaign-scheduler-queue'), useValue: schedulerQueueMock },
        { provide: ConfigService, useValue: configServiceMock },
      ],
    }).compile();

    service = module.get<CampaignService>(CampaignService);
  });

  describe('createCampaign', () => {
    it('should successfully resolve and pin template version', async () => {
      httpClientMock.get.mockReturnValue(of({ data: { id: 'temp-id', currentVersionId: 'pinned-version-uuid' } }));
      prismaMock.campaign.create.mockResolvedValue({ id: 'campaign-123' });

      const res = await service.createCampaign('tenant-1', {
        name: 'Promo Email',
        channel: CampaignChannel.EMAIL,
        segmentId: 'segment-123',
        templateId: 'temp-id',
      });

      expect(res).toEqual({ id: 'campaign-123' });
      expect(prismaMock.campaign.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          templateVersionId: 'pinned-version-uuid',
          status: 'draft',
        }),
      }));
    });

    it('should reject campaign creation if template has no published versions', async () => {
      httpClientMock.get.mockReturnValue(of({ data: { id: 'temp-id', currentVersionId: null } }));

      await expect(service.createCampaign('tenant-1', {
        name: 'Promo Email',
        channel: CampaignChannel.EMAIL,
        segmentId: 'segment-123',
        templateId: 'temp-id',
      })).rejects.toThrow(BadRequestException);
    });
  });

  describe('testSend', () => {
    it('should successfully run through full pipe and enqueue test job', async () => {
      prismaMock.campaign.findFirst.mockResolvedValue({
        id: 'campaign-123',
        channel: 'email',
        templateVersionId: 'pinned-version-uuid',
      });
      prismaMock.suppression.findFirst.mockResolvedValue(null);

      // Ingestion Bulk Fetch returns email and name
      httpClientMock.post.mockImplementation((url: string) => {
        if (url.includes('/attributes/bulk-fetch')) {
          return of({
            data: {
              results: [{
                userId: 'user-123',
                attributes: { email: 'user@example.com', name: 'Alice', '__consent.email': 'opted_in' },
              }],
            },
          });
        }
        if (url.includes('/render')) {
          return of({ data: { subject: 'Hey Alice', body: { html: 'Hello Alice' } } });
        }
        return of({ data: null });
      });

      const res = await service.testSend('tenant-1', 'campaign-123', { userId: 'user-123' });
      expect(res).toEqual({ success: true });
      expect(emailQueueMock.add).toHaveBeenCalledWith('test-send-job', expect.objectContaining({
        recipient: 'user@example.com',
        subject: 'Hey Alice',
        body: { html: 'Hello Alice' },
      }));
    });

    it('should throw 409 Conflict if test recipient is manually suppressed', async () => {
      prismaMock.campaign.findFirst.mockResolvedValue({
        id: 'campaign-123',
        channel: 'email',
      });
      prismaMock.suppression.findFirst.mockResolvedValue({ id: 'supp-123', reason: 'Unsubscribed' });

      await expect(service.testSend('tenant-1', 'campaign-123', { userId: 'user-123' }))
        .rejects.toThrow(ConflictException);
    });

    it('should throw 409 Conflict if test recipient is opted out', async () => {
      prismaMock.campaign.findFirst.mockResolvedValue({
        id: 'campaign-123',
        channel: 'email',
        templateVersionId: 'pinned-version-uuid',
      });
      prismaMock.suppression.findFirst.mockResolvedValue(null);

      httpClientMock.post.mockImplementation((url: string) => {
        if (url.includes('/attributes/bulk-fetch')) {
          return of({
            data: {
              results: [{
                userId: 'user-123',
                attributes: { email: 'user@example.com', name: 'Alice', '__consent.email': 'opted_out' },
              }],
            },
          });
        }
        return of({ data: null });
      });

      await expect(service.testSend('tenant-1', 'campaign-123', { userId: 'user-123' }))
        .rejects.toThrow(ConflictException);
    });
  });

  describe('scheduleCampaign & reschedule handling', () => {
    it('should cancel existing delayed job and create new delayed job on reschedule', async () => {
      prismaMock.campaign.findFirst.mockResolvedValue({ id: 'camp-123', status: 'scheduled' });
      prismaMock.schedule.findFirst.mockResolvedValue({ id: 'sched-old', bullmqJobId: 'job-old-id' });
      prismaMock.schedule.create.mockResolvedValue({ id: 'sched-new' });

      const mockJob = { remove: jest.fn() };
      schedulerQueueMock.getJob.mockResolvedValue(mockJob);

      const runAt = new Date(Date.now() + 60000).toISOString();
      const res = await service.scheduleCampaign('tenant-1', 'camp-123', { runAt });

      expect(res.status).toBe('scheduled');
      expect(schedulerQueueMock.getJob).toHaveBeenCalledWith('job-old-id');
      expect(mockJob.remove).toHaveBeenCalled();
      expect(prismaMock.schedule.delete).toHaveBeenCalledWith({ where: { id: 'sched-old' } });
      expect(schedulerQueueMock.add).toHaveBeenCalledWith('campaign-run-job', expect.objectContaining({
        campaignId: 'camp-123',
        scheduleId: 'sched-new',
      }), expect.objectContaining({ delay: expect.any(Number) }));
    });
  });

  describe('executeCampaignSend', () => {
    it('should paginated-iterate members and chunk sends into batch size jobs', async () => {
      prismaMock.campaign.findFirst.mockResolvedValue({
        id: 'campaign-123',
        channel: 'email',
        segmentId: 'seg-123',
        templateVersionId: 'ver-123',
      });

      // Iterative Pagination:
      // Page 1 returns 100 users. Page 2 returns 1 user. Page 3 returns 0 users.
      const page1Users = Array.from({ length: 100 }, (_, i) => `user-${i + 1}`);
      httpClientMock.get.mockImplementation((url: string) => {
        if (url.includes('page=1')) return of({ data: page1Users });
        if (url.includes('page=2')) return of({ data: ['user-101'] });
        return of({ data: [] });
      });

      // Ingestion returns consent & attributes for all users dynamically
      httpClientMock.post.mockImplementation((url: string, body: any) => {
        if (url.includes('/attributes/bulk-fetch')) {
          const userIds = body.userIds || [];
          const results = userIds.map((uId: string) => ({
            userId: uId,
            attributes: { email: `${uId}@example.com`, '__consent.email': 'opted_in' },
          }));
          return of({
            data: { results },
          });
        }
        if (url.includes('/render')) {
          return of({ data: { subject: 'Promo', body: { html: 'Hello' } } });
        }
        return of({ data: null });
      });

      prismaMock.suppression.findMany.mockResolvedValue([]);

      // Override SEND_JOB_BATCH_SIZE to 50 for this test
      configServiceMock.get.mockImplementation((key: string) => {
        if (key === 'TEMPLATE_SERVICE_URL') return 'http://template-service';
        if (key === 'INGESTION_SERVICE_URL') return 'http://ingestion-service';
        if (key === 'SEGMENTATION_SERVICE_URL') return 'http://segmentation-service';
        if (key === 'SEND_JOB_BATCH_SIZE') return 50;
        return undefined;
      });

      await service.executeCampaignSend('tenant-1', 'campaign-123');

      // Since batch size = 50, and we have 101 recipients:
      // We expect 3 separate email queue jobs (50, 50, 1)
      expect(emailQueueMock.add).toHaveBeenCalledTimes(3);
      expect(prismaMock.campaign.update).toHaveBeenCalledWith({
        where: { id: 'campaign-123' },
        data: { status: 'sent' },
      });
    });

    it('should respect manual suppression precedence over consent opted_in', async () => {
      prismaMock.campaign.findFirst.mockResolvedValue({
        id: 'campaign-123',
        channel: 'email',
        segmentId: 'seg-123',
        templateVersionId: 'ver-123',
      });

      httpClientMock.get.mockReturnValue(of({ data: ['user-1'] }));
      httpClientMock.post.mockImplementation((url: string) => {
        if (url.includes('/attributes/bulk-fetch')) {
          return of({
            data: {
              results: [
                { userId: 'user-1', attributes: { email: 'user1@example.com', '__consent.email': 'opted_in' } },
              ],
            },
          });
        }
        if (url.includes('/render')) {
          return of({ data: { subject: 'Promo', body: { html: 'Hello' } } });
        }
        return of({ data: null });
      });

      // User-1 is locally suppressed matching the channel
      prismaMock.suppression.findMany.mockResolvedValue([{ userId: 'user-1', channel: 'email' }]);

      await expect(service.executeCampaignSend('tenant-1', 'campaign-123'))
        .rejects.toThrow(BadRequestException); // throws since no eligible recipients remain

      expect(prismaMock.campaign.update).toHaveBeenCalledWith({
        where: { id: 'campaign-123' },
        data: { status: 'failed' },
      });
    });

    it('should handle ingestion bulk-fetch downstream failure loudly', async () => {
      prismaMock.campaign.findFirst.mockResolvedValue({
        id: 'campaign-123',
        channel: 'email',
        segmentId: 'seg-123',
      });

      httpClientMock.get.mockReturnValue(of({ data: ['user-1'] }));
      httpClientMock.post.mockImplementation(() => throwError(() => new Error('Connection timeout')));

      await expect(service.executeCampaignSend('tenant-1', 'campaign-123'))
        .rejects.toThrow(ServiceUnavailableException);

      expect(prismaMock.campaign.update).toHaveBeenCalledWith({
        where: { id: 'campaign-123' },
        data: { status: 'failed' },
      });
    });
  });
});
