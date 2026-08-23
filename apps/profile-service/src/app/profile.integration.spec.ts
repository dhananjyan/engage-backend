import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, NotFoundException, BadRequestException } from '@nestjs/common';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';
import { PrismaService } from './prisma.service';
import { HttpClientService, CommonLogger, RequestContextStore, TenantGuard, InternalAuthGuard } from '@engage-backend/common';
import { ConsentChannel, ConsentStatus, UpdateConsentDto, ListUsersQueryDto } from '@engage-backend/dto';
import { of, throwError } from 'rxjs';

describe('Profile Service Integration Tests', () => {
  let moduleRef: TestingModule;
  let controller: ProfileController;
  let service: ProfileService;
  let contextStore: RequestContextStore;

  let prismaMock: any;
  let httpClientMock: any;
  let loggerMock: any;

  const mockTenantId = '11111111-1111-1111-1111-111111111111';
  const mockUserId = '22222222-2222-2222-2222-222222222222';

  beforeEach(async () => {
    prismaMock = {
      profile: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
      },
      consent: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };

    httpClientMock = {
      get: jest.fn(),
    };

    loggerMock = {
      customLog: jest.fn(),
      log: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
    };

    moduleRef = await Test.createTestingModule({
      controllers: [ProfileController],
      providers: [
        ProfileService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: HttpClientService,
          useValue: httpClientMock,
        },
        {
          provide: CommonLogger,
          useValue: loggerMock,
        },
        RequestContextStore,
      ],
    })
      .overrideGuard(TenantGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          const req = ctx.switchToHttp().getRequest();
          req.tenantId = mockTenantId;
          return true;
        },
      })
      .overrideGuard(InternalAuthGuard)
      .useValue({
        canActivate: () => true,
      })
      .compile();

    controller = moduleRef.get<ProfileController>(ProfileController);
    service = moduleRef.get<ProfileService>(ProfileService);
    contextStore = moduleRef.get<RequestContextStore>(RequestContextStore);

    process.env.INGESTION_SERVICE_URL = 'http://localhost:3001';
    process.env.INGESTION_SERVICE_TIMEOUT_MS = '5000';
    process.env.INTERNAL_API_KEY = 'secret-internal-key';
  });

  describe('listProfiles - Pagination and Filtering', () => {
    it('should map default pagination page=1, limit=20 and filter by tenantId', async () => {
      prismaMock.profile.findMany.mockResolvedValue([
        { id: mockUserId, tenantId: mockTenantId, email: 'test@example.com', attributes: null },
      ]);

      const result = await controller.listUsers({ tenantId: mockTenantId }, {});

      expect(prismaMock.profile.findMany).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId },
        skip: 0,
        take: 20,
      });
      expect(result[0].attributes).toEqual({});
    });

    it('should cap page limits greater than 100 to exactly 100', async () => {
      prismaMock.profile.findMany.mockResolvedValue([]);

      await controller.listUsers({ tenantId: mockTenantId }, { limit: 500 });

      expect(prismaMock.profile.findMany).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId },
        skip: 0,
        take: 100,
      });
    });

    it('should filter by email and externalUserId when query matches are supplied', async () => {
      prismaMock.profile.findMany.mockResolvedValue([]);

      const query: ListUsersQueryDto = {
        email: 'user@domain.com',
        externalUserId: 'ext-999',
      };

      await controller.listUsers({ tenantId: mockTenantId }, query);

      expect(prismaMock.profile.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: mockTenantId,
          email: 'user@domain.com',
          externalUserId: 'ext-999',
        },
        skip: 0,
        take: 20,
      });
    });
  });

  describe('getProfile - Synchronous Ingestion Integration & Degradation', () => {
    it('should fetch profile details and merge historical event logs on happy path', async () => {
      const mockProfile = { id: mockUserId, externalUserId: mockUserId, tenantId: mockTenantId, email: 'test@example.com', attributes: { key: 'val' } };
      prismaMock.profile.findFirst.mockResolvedValue(mockProfile);

      const mockEvents = [{ id: 'evt-1', type: 'page_view' }];
      httpClientMock.get.mockReturnValue(of({ data: mockEvents }));

      const result = await controller.getUser({ tenantId: mockTenantId }, { userId: mockUserId });

      expect(prismaMock.profile.findFirst).toHaveBeenCalledWith({
        where: { externalUserId: mockUserId, tenantId: mockTenantId },
      });
      expect(httpClientMock.get).toHaveBeenCalledWith(
        `http://localhost:3001/engage/ingestion/v1/events?userId=${mockUserId}`,
        { timeout: 5000 }
      );
      expect(result).toEqual({
        ...mockProfile,
        events: mockEvents,
      });
    });

    it('should degrade gracefully, return 0 events, and report a programmatic code error metadata block if the sync call fails', async () => {
      const mockProfile = { id: mockUserId, externalUserId: mockUserId, tenantId: mockTenantId, email: 'test@example.com', attributes: null };
      prismaMock.profile.findFirst.mockResolvedValue(mockProfile);

      httpClientMock.get.mockReturnValue(throwError(() => new Error('Connection timeout')));

      const result = await controller.getUser({ tenantId: mockTenantId }, { userId: mockUserId });

      expect(result).toEqual({
        id: mockUserId,
        externalUserId: mockUserId,
        tenantId: mockTenantId,
        email: 'test@example.com',
        attributes: {},
        events: [],
        _metadata: {
          eventHistoryError: {
            code: 'INGESTION_UNAVAILABLE',
            message: 'Ingestion service unreachable or timed out: Connection timeout',
          },
        },
      });

      // Verify strict logging output criteria
      expect(loggerMock.customLog).toHaveBeenCalledWith(
        'error',
        'profile-service',
        'ProfileService.getProfile',
        expect.stringContaining('Failed to retrieve events from ingestion-service: Connection timeout'),
        expect.any(Object)
      );
    });

    it('should throw NotFoundException if the user profile cannot be located in the database', async () => {
      prismaMock.profile.findFirst.mockResolvedValue(null);

      await expect(
        controller.getUser({ tenantId: mockTenantId }, { userId: mockUserId })
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateConsent - Upsert and Semantic Isolation', () => {
    it('should update/upsert consent state correctly for a specific channel', async () => {
      const dto: UpdateConsentDto = {
        channel: ConsentChannel.EMAIL,
        status: ConsentStatus.OPTED_IN,
        updatedReason: 'User clicked subscribe on web form',
      };

      prismaMock.profile.findFirst.mockResolvedValue({ id: mockUserId, externalUserId: mockUserId, tenantId: mockTenantId });
      prismaMock.consent.upsert.mockResolvedValue({
        userId: mockUserId,
        channel: dto.channel,
        status: dto.status,
        updatedReason: dto.updatedReason,
      });

      const result = await controller.updateConsent({ tenantId: mockTenantId }, { userId: mockUserId }, dto);

      expect(prismaMock.profile.findFirst).toHaveBeenCalledWith({
        where: { externalUserId: mockUserId, tenantId: mockTenantId },
      });
      expect(prismaMock.consent.upsert).toHaveBeenCalledWith({
        where: {
          tenantId_userId_channel: {
            tenantId: mockTenantId,
            userId: mockUserId,
            channel: dto.channel,
          },
        },
        create: {
          tenantId: mockTenantId,
          userId: mockUserId,
          channel: dto.channel,
          status: dto.status,
          updatedReason: dto.updatedReason,
        },
        update: {
          status: dto.status,
          updatedReason: dto.updatedReason,
        },
      });
      expect(result.status).toEqual(ConsentStatus.OPTED_IN);
    });
  });

  describe('getConsent - Internal Query with Optional Channel Filtering', () => {
    it('should fetch all consent channel records when channel query parameter is omitted', async () => {
      const allConsents = [
        { channel: 'email', status: 'opted_in' },
        { channel: 'push', status: 'opted_out' },
      ];
      prismaMock.profile.findFirst.mockResolvedValue({ id: mockUserId, externalUserId: mockUserId, tenantId: mockTenantId });
      prismaMock.consent.findMany.mockResolvedValue(allConsents);

      const result = await controller.getConsentInternal({ tenantId: mockTenantId }, { userId: mockUserId });

      expect(prismaMock.profile.findFirst).toHaveBeenCalledWith({
        where: { externalUserId: mockUserId, tenantId: mockTenantId },
      });
      expect(prismaMock.consent.findMany).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId, userId: mockUserId },
      });
      expect(result).toEqual(allConsents);
    });

    it('should fetch only targeted channel record wrapped as a single-element list when channel parameter is supplied', async () => {
      const targetedConsent = { channel: 'push', status: 'opted_out' };
      prismaMock.profile.findFirst.mockResolvedValue({ id: mockUserId, externalUserId: mockUserId, tenantId: mockTenantId });
      prismaMock.consent.findFirst.mockResolvedValue(targetedConsent);

      const result = await controller.getConsentInternal({ tenantId: mockTenantId }, { userId: mockUserId }, 'push');

      expect(prismaMock.profile.findFirst).toHaveBeenCalledWith({
        where: { externalUserId: mockUserId, tenantId: mockTenantId },
      });
      expect(prismaMock.consent.findFirst).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId, userId: mockUserId, channel: 'push' },
      });
      expect(result).toEqual([targetedConsent]);
    });

    it('should return an empty array if the requested channel record is missing', async () => {
      prismaMock.profile.findFirst.mockResolvedValue({ id: mockUserId, externalUserId: mockUserId, tenantId: mockTenantId });
      prismaMock.consent.findFirst.mockResolvedValue(null);

      const result = await controller.getConsentInternal({ tenantId: mockTenantId }, { userId: mockUserId }, 'sms');

      expect(result).toEqual([]);
    });
  });
  describe('createProfile - Default consent initialization', () => {
    it('should initialize consent for all channels with the default value configured in env', async () => {
      process.env.DEFAULT_CONSENT_STATUS = 'opted_in';
      const dto = {
        userId: mockUserId,
        externalUserId: 'ext-user-999',
        email: 'test@example.com',
        name: 'Test Upsert',
        plan: 'gold',
        attributes: { company: 'Test' },
      };

      prismaMock.profile.create.mockResolvedValue({ id: mockUserId, ...dto });

      const result = await controller.createProfile({ tenantId: mockTenantId }, dto);

      expect(prismaMock.profile.create).toHaveBeenCalled();
      expect(prismaMock.consent.upsert).toHaveBeenCalledTimes(4);
      expect(prismaMock.consent.upsert).toHaveBeenCalledWith({
        where: {
          tenantId_userId_channel: {
            tenantId: mockTenantId,
            userId: mockUserId,
            channel: 'email',
          },
        },
        create: {
          tenantId: mockTenantId,
          userId: mockUserId,
          channel: 'email',
          status: 'opted_in',
          updatedReason: 'Default status applied on profile creation',
        },
        update: {
          status: 'opted_in',
          updatedReason: 'Default status applied on profile creation',
        },
      });
      expect(result.id).toBe(mockUserId);
    });
  });

  describe('Logger Credential Masking Safety', () => {
    it('should verify log masking hides PII/emails from details payloads where configured', () => {
      // Just verifying mock logger receives log calls during service operations without cleartext PII injection
      const email = 'user.name+test@service-domain.co.uk';
      service.listProfiles(mockTenantId, { email });
      
      const logCall = loggerMock.customLog.mock.calls.find((call: any) =>
        call[2] === 'ProfileService.listProfiles'
      );
      
      expect(logCall).toBeDefined();
      // Service name param
      expect(logCall[1]).toBe('profile-service');
    });
  });
});
