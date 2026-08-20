import { Test, TestingModule } from '@nestjs/testing';
import { CampaignService } from './campaign.service';
import { PrismaService } from './prisma.service';
import { HttpClientService, CommonLogger, RequestContextStore } from '@engage-backend/common';
import { getQueueToken } from '@nestjs/bullmq';
import { of } from 'rxjs';

describe('CampaignService Business Logic', () => {
  let service: CampaignService;
  let prismaMock: any;
  let httpClientMock: any;
  let emailQueueMock: any;
  let pushQueueMock: any;

  beforeEach(async () => {
    prismaMock = {
      campaign: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      suppression: {
        findFirst: jest.fn(),
      },
      schedule: {
        create: jest.fn(),
      },
    };

    httpClientMock = {
      get: jest.fn(),
      post: jest.fn(),
    };

    emailQueueMock = { add: jest.fn() };
    pushQueueMock = { add: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: HttpClientService, useValue: httpClientMock },
        { provide: CommonLogger, useValue: { customLog: jest.fn(), log: jest.fn(), error: jest.fn(), warn: jest.fn() } },
        { provide: RequestContextStore, useValue: { get: () => ({ requestId: 'test-urc', timestamp: '2026-08-18T00:00:00Z' }) } },
        { provide: getQueueToken('email-channel-queue'), useValue: emailQueueMock },
        { provide: getQueueToken('push-channel-queue'), useValue: pushQueueMock },
      ],
    }).compile();

    service = module.get<CampaignService>(CampaignService);
  });

  it('should filter out suppressed or opted out users during orchestrator execution', async () => {
    const tenantId = 'tenant-123';
    const campaignId = 'campaign-abc';

    prismaMock.campaign.findFirst.mockResolvedValue({
      id: campaignId,
      tenantId,
      name: 'Promo Email',
      channel: 'email',
      segmentId: 'seg-111',
      templateId: 'temp-222',
      templateVersionId: 'temp-ver-333',
      status: 'draft',
    });

    httpClientMock.get.mockImplementation((url: string) => {
      if (url.includes('/segments/seg-111/members')) {
        return of({ data: ['user-1', 'user-2', 'user-3'] });
      }
      if (url.includes('/templates/temp-222/versions/temp-ver-333')) {
        return of({ data: { subject: 'Hello {{ name }}', body: { text: 'Welcome!' } } });
      }
      if (url.includes('/users/user-1/consent')) {
        return of({ data: [{ channel: 'email', status: 'opted_in' }] });
      }
      if (url.includes('/users/user-2/consent')) {
        return of({ data: [{ channel: 'email', status: 'opted_in' }] });
      }
      if (url.includes('/users/user-3/consent')) {
        return of({ data: [{ channel: 'email', status: 'opted_out' }] });
      }
      if (url.includes('/users/user-1')) {
        return of({ data: { id: 'user-1', email: 'user1@example.com', name: 'User One' } });
      }
      return of({ data: null });
    });

    prismaMock.suppression.findFirst.mockImplementation((params: any) => {
      const userId = params.where.userId;
      if (userId === 'user-2') {
        return Promise.resolve({ id: 'supp-id', reason: 'Hard bounced' });
      }
      return Promise.resolve(null);
    });

    await service.executeCampaignSend(tenantId, campaignId);

    expect(prismaMock.campaign.update).toHaveBeenCalledWith({
      where: { id: campaignId },
      data: { status: 'sending' },
    });
    expect(prismaMock.campaign.update).toHaveBeenCalledWith({
      where: { id: campaignId },
      data: { status: 'sent' },
    });

    expect(emailQueueMock.add).toHaveBeenCalledTimes(1);
    expect(emailQueueMock.add).toHaveBeenLastCalledWith('campaign-send-job', expect.objectContaining({
      campaignId,
      userId: 'user-1',
      recipient: 'user1@example.com',
    }));

    const enqueuedUserIds = emailQueueMock.add.mock.calls.map((call: any) => call[1].userId);
    expect(enqueuedUserIds).not.toContain('user-2');
    expect(enqueuedUserIds).not.toContain('user-3');
  });
});
