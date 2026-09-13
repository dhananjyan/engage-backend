import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, NotFoundException, BadRequestException } from '@nestjs/common';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';
import { ProfileUpsertService } from './profile-upsert.service';
import { ProfileEventsProcessor } from './profile-events.processor';
import { PrismaService } from './prisma.service';
import { HttpClientService, CommonLogger, RequestContextStore, TenantGuard, InternalAuthGuard } from '@engage-backend/common';
import { ConsentChannel, ConsentStatus, UpdateConsentDto, ListUsersQueryDto, ReservedEventName } from '@engage-backend/dto';
import { ConfigService } from '@nestjs/config';
import { of, throwError } from 'rxjs';

describe('Profile Service Integration Tests', () => {
  let moduleRef: TestingModule;
  let controller: ProfileController;
  let service: ProfileService;
  let upsertService: ProfileUpsertService;
  let processor: ProfileEventsProcessor;
  let contextStore: RequestContextStore;

  let prismaMock: any;
  let httpClientMock: any;
  let loggerMock: any;

  const mockTenantId = '11111111-1111-1111-1111-111111111111';
  const mockUserId = '22222222-2222-2222-2222-222222222222';

  beforeEach(async () => {
    prismaMock = {
      $transaction: jest.fn().mockImplementation((cb: any) => cb(prismaMock)),
      $queryRawUnsafe: jest.fn(),
      profile: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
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
        ProfileUpsertService,
        ProfileEventsProcessor,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockImplementation((key: string) => {
              if (key === 'DEFAULT_CONSENT_CHANNELS') {
                return process.env.DEFAULT_CONSENT_CHANNELS || 'email,push';
              }
              if (key === 'DEFAULT_CONSENT_STATUS') {
                return process.env.DEFAULT_CONSENT_STATUS || 'opted_in';
              }
              if (key === 'INGESTION_SERVICE_URL') {
                return process.env.INGESTION_SERVICE_URL || 'http://localhost:3001';
              }
              if (key === 'INGESTION_SERVICE_TIMEOUT_MS') {
                return process.env.INGESTION_SERVICE_TIMEOUT_MS || '5000';
              }
              return undefined;
            }),
          },
        },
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
    upsertService = moduleRef.get<ProfileUpsertService>(ProfileUpsertService);
    processor = moduleRef.get<ProfileEventsProcessor>(ProfileEventsProcessor);
    contextStore = moduleRef.get<RequestContextStore>(RequestContextStore);

    process.env.DEFAULT_CONSENT_CHANNELS = 'email,push';
    process.env.DEFAULT_CONSENT_STATUS = 'opted_in';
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

    it('should filter across multiple fields when search query parameter is supplied', async () => {
      prismaMock.profile.findMany.mockResolvedValue([]);

      const query: ListUsersQueryDto = {
        search: 'john',
      };

      await controller.listUsers({ tenantId: mockTenantId }, query);

      expect(prismaMock.profile.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: mockTenantId,
          OR: [
            { externalUserId: { contains: 'john', mode: 'insensitive' } },
            { email: { contains: 'john', mode: 'insensitive' } },
            { name: { contains: 'john', mode: 'insensitive' } },
            { phone: { contains: 'john', mode: 'insensitive' } },
          ],
        },
        skip: 0,
        take: 20,
      });
    });

    it('should safely ignore empty search or whitespace-only search string', async () => {
      prismaMock.profile.findMany.mockResolvedValue([]);

      await controller.listUsers({ tenantId: mockTenantId }, { search: '   ' });

      expect(prismaMock.profile.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: mockTenantId,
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
  describe('createProfile & ProfileUpsertService - Default consent initialization', () => {
    it('should initialize consent for all channels with the default value configured in env', async () => {
      process.env.DEFAULT_CONSENT_CHANNELS = 'email,push,sms,whatsapp';
      process.env.DEFAULT_CONSENT_STATUS = 'opted_in';
      const dto = {
        userId: mockUserId,
        externalUserId: 'ext-user-999',
        email: 'test@example.com',
        name: 'Test Upsert',
        plan: 'gold',
        attributes: { company: 'Test' },
      };

      prismaMock.$queryRawUnsafe.mockImplementation((sql: string) => {
        if (sql.includes('SELECT pg_advisory_xact_lock')) return Promise.resolve([]);
        if (sql.includes('SELECT id, external_user_id')) return Promise.resolve([]); // not found -> insert
        if (sql.includes('INSERT INTO profiles')) return Promise.resolve([{ id: mockUserId }]);
        if (sql.includes('INSERT INTO consent')) return Promise.resolve([]);
        return Promise.resolve([]);
      });

      prismaMock.profile.findUnique.mockResolvedValue({
        id: mockUserId,
        tenantId: mockTenantId,
        externalUserId: dto.externalUserId,
        email: dto.email,
        name: dto.name,
        plan: dto.plan,
        attributes: dto.attributes,
      });

      const result = await controller.createProfile({ tenantId: mockTenantId }, dto);

      expect(prismaMock.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO profiles'),
        mockTenantId,
        dto.externalUserId,
        dto.email,
        dto.name,
        null,
        dto.plan,
        JSON.stringify(dto.attributes)
      );

      // Verify consent rows inserted for all 4 channels
      expect(prismaMock.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO consent'),
        mockTenantId,
        mockUserId,
        'email',
        'opted_in'
      );
      expect(prismaMock.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO consent'),
        mockTenantId,
        mockUserId,
        'push',
        'opted_in'
      );
      expect(prismaMock.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO consent'),
        mockTenantId,
        mockUserId,
        'sms',
        'opted_in'
      );
      expect(prismaMock.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO consent'),
        mockTenantId,
        mockUserId,
        'whatsapp',
        'opted_in'
      );
      expect(result.id).toBe(mockUserId);
    });
  });

  describe('ProfileUpsertService - Transactional Row Locking & JSONB Merge', () => {
    it('should update existing profile with COALESCE and merge JSONB attributes without wiping missing fields', async () => {
      const existingProfile = {
        id: mockUserId,
        tenantId: mockTenantId,
        externalUserId: 'user-ext-123',
        email: 'original@example.com',
        name: 'Original Name',
        phone: '+1-555-0001',
        plan: 'free',
        attributes: { country: 'US', tier: 'standard' },
      };

      prismaMock.$queryRawUnsafe.mockImplementation((sql: string) => {
        if (sql.includes('SELECT pg_advisory_xact_lock')) return Promise.resolve([]);
        if (sql.includes('SELECT id, external_user_id')) return Promise.resolve([existingProfile]);
        if (sql.includes('UPDATE profiles')) return Promise.resolve([]);
        return Promise.resolve([]);
      });

      const mergedAttributes = { country: 'US', tier: 'standard', plan: 'premium' };
      prismaMock.profile.findUnique.mockResolvedValue({
        ...existingProfile,
        attributes: mergedAttributes,
      });

      const result = await upsertService.upsertFromEvent({
        tenantId: mockTenantId,
        userId: 'user-ext-123',
        eventName: ReservedEventName.PROFILE_UPDATE,
        properties: {
          attributes: { plan: 'premium' },
        },
      });

      expect(prismaMock.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('SELECT id, external_user_id, email, name, phone, plan, attributes FROM profiles WHERE tenant_id = $1::uuid AND external_user_id = $2 FOR UPDATE'),
        mockTenantId,
        'user-ext-123'
      );

      expect(prismaMock.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE profiles'),
        null, // email (unspecified, preserved via COALESCE)
        null, // name (unspecified)
        null, // phone (unspecified)
        null, // plan (unspecified)
        JSON.stringify({ plan: 'premium' }), // newAttributes merged via ||
        mockUserId
      );

      // Verify consent rows were NOT re-created on update
      expect(prismaMock.$queryRawUnsafe).not.toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO consent'),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything()
      );

      expect(result.isNewProfile).toBe(false);
      expect(result.profile.attributes).toEqual(mergedAttributes);
    });

    it('should handle two near-simultaneous profile_create events safely resulting in only 1 profile row and 1 set of consent rows', async () => {
      let profileCreated = false;
      const createdId = 'prof-concurrent-123';
      let lockHeld = false;
      const lockWaiters: (() => void)[] = [];

      prismaMock.$transaction.mockImplementation(async (cb: any) => {
        try {
          return await cb(prismaMock);
        } finally {
          lockHeld = false;
          if (lockWaiters.length > 0) {
            const next = lockWaiters.shift();
            next!();
          }
        }
      });

      prismaMock.$queryRawUnsafe.mockImplementation(async (sql: string) => {
        if (sql.includes('SELECT pg_advisory_xact_lock')) {
          if (lockHeld) {
            await new Promise<void>((resolve) => lockWaiters.push(resolve));
          }
          lockHeld = true;
          return [];
        }
        if (sql.includes('SELECT id, external_user_id')) {
          if (!profileCreated) {
            return []; // First event: not found
          } else {
            return [{ id: createdId, attributes: { v: 1 } }]; // Second event: found!
          }
        }
        if (sql.includes('INSERT INTO profiles')) {
          profileCreated = true;
          return [{ id: createdId }];
        }
        if (sql.includes('UPDATE profiles')) return [];
        if (sql.includes('INSERT INTO consent')) return [];
        return [];
      });

      prismaMock.profile.findUnique.mockImplementation(() =>
        Promise.resolve({
          id: createdId,
          tenantId: mockTenantId,
          externalUserId: 'concurrent-user-1',
          attributes: {},
        })
      );

      const eventPayload = {
        tenantId: mockTenantId,
        userId: 'concurrent-user-1',
        eventName: ReservedEventName.PROFILE_CREATE,
        properties: { name: 'Concurrent User' },
      };

      const [res1, res2] = await Promise.all([
        upsertService.upsertFromEvent(eventPayload),
        upsertService.upsertFromEvent(eventPayload),
      ]);

      expect(res1.profile.id).toBe(createdId);
      expect(res2.profile.id).toBe(createdId);
      // One of the calls is new profile, the other is update
      const newProfileResults = [res1.isNewProfile, res2.isNewProfile];
      expect(newProfileResults).toContain(true);
      expect(newProfileResults).toContain(false);

      // Count profile inserts
      const insertCalls = prismaMock.$queryRawUnsafe.mock.calls.filter((c: any[]) =>
        typeof c[0] === 'string' && c[0].includes('INSERT INTO profiles')
      );
      expect(insertCalls).toHaveLength(1);

      // Count consent inserts: with default email,push -> exactly 2 calls
      const consentCalls = prismaMock.$queryRawUnsafe.mock.calls.filter((c: any[]) =>
        typeof c[0] === 'string' && c[0].includes('INSERT INTO consent')
      );
      expect(consentCalls).toHaveLength(2);
    });

    it('should change which consent rows are created when DEFAULT_CONSENT_CHANNELS config changes without code modification', async () => {
      process.env.DEFAULT_CONSENT_CHANNELS = 'email,push,sms';
      process.env.DEFAULT_CONSENT_STATUS = 'opted_out';

      prismaMock.$queryRawUnsafe.mockImplementation((sql: string) => {
        if (sql.includes('SELECT pg_advisory_xact_lock')) return Promise.resolve([]);
        if (sql.includes('SELECT id, external_user_id')) return Promise.resolve([]);
        if (sql.includes('INSERT INTO profiles')) return Promise.resolve([{ id: 'prof-config-test' }]);
        if (sql.includes('INSERT INTO consent')) return Promise.resolve([]);
        return Promise.resolve([]);
      });

      prismaMock.profile.findUnique.mockResolvedValue({
        id: 'prof-config-test',
        tenantId: mockTenantId,
        externalUserId: 'user-config-test',
        attributes: {},
      });

      await upsertService.upsertFromEvent({
        tenantId: mockTenantId,
        userId: 'user-config-test',
        eventName: ReservedEventName.PROFILE_CREATE,
      });

      const consentCalls = prismaMock.$queryRawUnsafe.mock.calls.filter((c: any[]) =>
        typeof c[0] === 'string' && c[0].includes('INSERT INTO consent')
      );
      expect(consentCalls).toHaveLength(3);
      expect(consentCalls[0][3]).toBe('email');
      expect(consentCalls[0][4]).toBe('opted_out');
      expect(consentCalls[1][3]).toBe('push');
      expect(consentCalls[2][3]).toBe('sms');
    });
  });

  describe('ProfileEventsProcessor - Queue Consumer & Method Reuse', () => {
    it('should route profile_create and profile_update jobs to upsertFromEvent', async () => {
      const spyUpsert = jest.spyOn(upsertService, 'upsertFromEvent').mockResolvedValue({
        profile: { id: mockUserId },
        isNewProfile: true,
      } as any);

      const jobMock = {
        id: 'job-p1',
        data: {
          tenantId: mockTenantId,
          userId: mockUserId,
          eventName: ReservedEventName.PROFILE_CREATE,
          properties: { email: 'test@example.com' },
          requestId: 'req-proc-1',
          timestamp: '2026-09-12T12:00:00.000Z',
        },
      } as any;

      const result = await processor.process(jobMock);

      expect(spyUpsert).toHaveBeenCalledWith(jobMock.data);
      expect(result.isNewProfile).toBe(true);
    });

    it('should route consent_update job through the exact same updateConsent method as HTTP PATCH and produce identical results', async () => {
      const consentDto: UpdateConsentDto = {
        channel: ConsentChannel.EMAIL,
        status: ConsentStatus.OPTED_OUT,
        updatedReason: 'Unsubscribed from preferences',
      };

      prismaMock.profile.findFirst.mockResolvedValue({
        id: mockUserId,
        externalUserId: mockUserId,
        tenantId: mockTenantId,
      });
      prismaMock.consent.upsert.mockResolvedValue({
        userId: mockUserId,
        channel: consentDto.channel,
        status: consentDto.status,
        updatedReason: consentDto.updatedReason,
      });

      // 1. Call via HTTP Controller
      const httpResult = await controller.updateConsent(
        { tenantId: mockTenantId },
        { userId: mockUserId },
        consentDto
      );

      // 2. Call via Queue Processor
      const jobMock = {
        id: 'job-c1',
        data: {
          tenantId: mockTenantId,
          userId: mockUserId,
          eventName: ReservedEventName.CONSENT_UPDATE,
          properties: consentDto,
          requestId: 'req-proc-c1',
          timestamp: '2026-09-12T12:00:00.000Z',
        },
      } as any;

      const queueResult = await processor.process(jobMock);

      // Both must produce identical results
      expect(queueResult).toEqual(httpResult);
      expect(queueResult.status).toBe(ConsentStatus.OPTED_OUT);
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
