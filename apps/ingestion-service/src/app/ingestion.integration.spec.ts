import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, NotFoundException, BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { IngestionController } from './ingestion.controller';
import { IngestionService } from './ingestion.service';
import { PrismaService } from './prisma.service';
import { CsvImportProcessor } from './csv-import.processor';
import { CommonLogger, RequestContextStore, TenantGuard, InternalAuthGuard, HttpClientService } from '@engage-backend/common';
import { of } from 'rxjs';
import { Job } from 'bullmq';
import { getQueueToken } from '@nestjs/bullmq';
import { EventSource, ReservedEventName, ConsentChannel, ConsentStatus } from '@engage-backend/dto';
import { ConfigService } from '@nestjs/config';

describe('Ingestion Service Integration Tests', () => {
  let moduleRef: TestingModule;
  let controller: IngestionController;
  let service: IngestionService;
  let processor: CsvImportProcessor;
  let contextStore: RequestContextStore;

  let prismaMock: any;
  let loggerMock: any;
  let csvQueueMock: any;
  let profileEventsQueueMock: any;
  let httpClientMock: any;

  const mockTenantId = '11111111-1111-1111-1111-111111111111';
  const mockUserId = '22222222-2222-2222-2222-222222222222';
  const mockImportId = '33333333-3333-3333-3333-333333333333';

  beforeEach(async () => {
    prismaMock = {
      event: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      attribute: {
        upsert: jest.fn(),
      },
      importJob: {
        create: jest.fn().mockImplementation((args) => Promise.resolve({ id: mockImportId, ...args.data })),
        update: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    loggerMock = {
      customLog: jest.fn(),
      log: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
    };

    csvQueueMock = {
      add: jest.fn().mockResolvedValue({ id: 'job-id-123' }),
    };

    profileEventsQueueMock = {
      add: jest.fn().mockResolvedValue({ id: 'prof-job-123' }),
    };

    httpClientMock = {
      get: jest.fn().mockImplementation(() => of({ data: { id: mockUserId } })),
      post: jest.fn().mockImplementation(() => of({ data: {} })),
    };

    moduleRef = await Test.createTestingModule({
      controllers: [IngestionController],
      providers: [
        IngestionService,
        CsvImportProcessor,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: CommonLogger,
          useValue: loggerMock,
        },
        {
          provide: 'csv-import-queueQueue',
          useValue: csvQueueMock,
        },
        {
          provide: 'BullQueue_csv-import-queue',
          useValue: csvQueueMock,
        },
        {
          provide: getQueueToken('csv-import-queue'),
          useValue: csvQueueMock,
        },
        {
          provide: 'profile-eventsQueue',
          useValue: profileEventsQueueMock,
        },
        {
          provide: 'BullQueue_profile-events',
          useValue: profileEventsQueueMock,
        },
        {
          provide: getQueueToken('profile-events'),
          useValue: profileEventsQueueMock,
        },
        {
          provide: HttpClientService,
          useValue: httpClientMock,
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockImplementation((key: string) => {
              if (key === 'SYSTEM_EVENT_NAMES') {
                return '{"profile_created":"profile_created","login":"login","logout":"logout","consent_updated":"consent_updated"}';
              }
              return undefined;
            }),
          },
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

    controller = moduleRef.get<IngestionController>(IngestionController);
    service = moduleRef.get<IngestionService>(IngestionService);
    processor = moduleRef.get<CsvImportProcessor>(CsvImportProcessor);
    contextStore = moduleRef.get<RequestContextStore>(RequestContextStore);

    process.env.MAX_EVENT_PAYLOAD_BYTES = '200';
    process.env.MAX_ATTRIBUTES_PAYLOAD_BYTES = '200';
    process.env.MAX_CSV_IMPORT_SIZE_BYTES = '500';
  });

  describe('Event & Attribute Ingestion - Size limits checks', () => {
    it('should ingest valid event payloads under configured limit', async () => {
      const dto = {
        eventName: 'test_event',
        userId: mockUserId,
        source: EventSource.API,
        occurredAt: new Date().toISOString(),
        properties: { key: 'val' },
      };

      prismaMock.event.create.mockResolvedValue({ id: 'evt-123', ...dto });

      const result = await controller.ingestEvent({ tenantId: mockTenantId }, dto);

      expect(prismaMock.event.create).toHaveBeenCalled();
      expect(result.id).toBe('evt-123');
    });

    it('should reject events exceeding MAX_EVENT_PAYLOAD_BYTES with 413 PayloadTooLargeException', async () => {
      const oversizedProperties = 'a'.repeat(300);
      const dto = {
        eventName: 'large_event',
        userId: mockUserId,
        source: EventSource.API,
        occurredAt: new Date().toISOString(),
        properties: { content: oversizedProperties },
      };

      await expect(
        controller.ingestEvent({ tenantId: mockTenantId }, dto)
      ).rejects.toThrow(PayloadTooLargeException);
    });

    it('should reject attributes exceeding MAX_ATTRIBUTES_PAYLOAD_BYTES with 413 PayloadTooLargeException', async () => {
      const oversizedValue = 'b'.repeat(300);
      const dto = {
        userId: mockUserId,
        attributes: { bio: oversizedValue },
      };

      await expect(
        controller.ingestAttributes({ tenantId: mockTenantId }, dto)
      ).rejects.toThrow(PayloadTooLargeException);
    });
  });

  describe('CSV Upload - Size limits & Asynchronous Enqueuing', () => {
    it('should accept valid file, save importJob as pending, and enqueue job immediately', async () => {
      const fileMock = {
        originalname: 'users.csv',
        buffer: Buffer.from('userId,type,key,value\nuser1,event,click,props'),
        size: 100,
      };

      contextStore.enterWith({ requestId: 'req-uuid-123', timestamp: 'ts-123' });

      const result = await controller.uploadCsv({ tenantId: mockTenantId }, fileMock);

      expect(prismaMock.importJob.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          fileName: 'users.csv',
          status: 'pending',
        },
      });

      expect(csvQueueMock.add).toHaveBeenCalledWith('csv-import-job', {
        importJobId: mockImportId,
        tenantId: mockTenantId,
        csvContent: fileMock.buffer.toString(),
        requestId: 'req-uuid-123',
        timestamp: 'ts-123',
      });

      expect(result.id).toBe(mockImportId);
    });

    it('should reject CSV files exceeding MAX_CSV_IMPORT_SIZE_BYTES with 413 PayloadTooLargeException', async () => {
      const fileMock = {
        originalname: 'large.csv',
        buffer: Buffer.from('a'.repeat(600)),
        size: 600,
      };

      await expect(
        controller.uploadCsv({ tenantId: mockTenantId }, fileMock)
      ).rejects.toThrow(PayloadTooLargeException);
    });
  });

  describe('Internal Events History Lookup - Pagination', () => {
    it('should fetch paginated list and cap limits to exactly 100', async () => {
      await controller.getEventsInternal({ tenantId: mockTenantId }, mockUserId, '2', '500');

      expect(prismaMock.event.findMany).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId, userId: mockUserId },
        skip: 100,
        take: 100,
        orderBy: { occurredAt: 'desc' },
      });
    });

    it('should fetch all tenant events when userId is omitted', async () => {
      await controller.getEventsInternal({ tenantId: mockTenantId }, undefined, '1', '20');

      expect(prismaMock.event.findMany).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId },
        skip: 0,
        take: 20,
        orderBy: { occurredAt: 'desc' },
      });
    });
  });

  describe('List Import Jobs - Pagination', () => {
    it('should list import jobs with pagination and cap limit to 100', async () => {
      const mockJobs = [
        {
          id: mockImportId,
          tenantId: mockTenantId,
          fileName: 'users.csv',
          status: 'completed',
          totalRows: 10,
          processedRows: 10,
          errorSummary: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
      prismaMock.importJob.findMany.mockResolvedValue(mockJobs);

      const result = await controller.listImportJobs({ tenantId: mockTenantId }, '2', '200');

      expect(prismaMock.importJob.findMany).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId },
        skip: 100,
        take: 100,
        orderBy: { createdAt: 'desc' },
      });
      expect(result).toEqual(mockJobs);
    });
  });

  describe('CsvImportProcessor - Background Worker Job processing', () => {
    it('should successfully parse CSV and load events/attributes into tables', async () => {
      const csvContent = [
        'userId,type,key,value,properties',
        `${mockUserId},event,purchase,,{"amount":100}`,
        `${mockUserId},attribute,plan,premium,`,
      ].join('\n');

      const jobMock = {
        data: {
          importJobId: mockImportId,
          tenantId: mockTenantId,
          csvContent,
          requestId: 'req-async-999',
          timestamp: 'ts-async-999',
        },
      } as Job;

      await processor.process(jobMock);

      expect(prismaMock.importJob.update).toHaveBeenCalledWith({
        where: { id: mockImportId },
        data: { status: 'processing' },
      });

      expect(prismaMock.event.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          userId: mockUserId,
          eventName: 'purchase',
          source: 'csv_import',
          occurredAt: expect.any(Date),
          properties: { amount: 100 },
        },
      });

      expect(prismaMock.attribute.upsert).toHaveBeenCalledWith({
        where: {
          tenantId_userId_key: {
            tenantId: mockTenantId,
            userId: mockUserId,
            key: 'plan',
          },
        },
        create: {
          tenantId: mockTenantId,
          userId: mockUserId,
          key: 'plan',
          value: 'premium',
        },
        update: {
          value: 'premium',
        },
      });

      expect(prismaMock.importJob.update).toHaveBeenLastCalledWith({
        where: { id: mockImportId },
        data: {
          status: 'completed',
          totalRows: 2,
          processedRows: 2,
          errorSummary: {
            failed_rows_count: 0,
            failures: [],
          },
        },
      });
    });

    it('should successfully parse CSV with non-UUID string userId without UUID validation errors', async () => {
      const nonUuidUserId = 'user-custom-string-999';
      const csvContent = [
        'userId,type,key,value,properties',
        `${nonUuidUserId},event,login,,{"device":"ios"}`,
        `${nonUuidUserId},attribute,status,active,`,
      ].join('\n');

      const jobMock = {
        data: {
          importJobId: mockImportId,
          tenantId: mockTenantId,
          csvContent,
          requestId: 'req-async-999',
          timestamp: 'ts-async-999',
        },
      } as Job;

      await processor.process(jobMock);

      expect(prismaMock.event.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          userId: nonUuidUserId,
          eventName: 'login',
          source: 'csv_import',
          occurredAt: expect.any(Date),
          properties: { device: 'ios' },
        },
      });

      expect(prismaMock.attribute.upsert).toHaveBeenCalledWith({
        where: {
          tenantId_userId_key: {
            tenantId: mockTenantId,
            userId: nonUuidUserId,
            key: 'status',
          },
        },
        create: {
          tenantId: mockTenantId,
          userId: nonUuidUserId,
          key: 'status',
          value: 'active',
        },
        update: {
          value: 'active',
        },
      });

      expect(prismaMock.importJob.update).toHaveBeenLastCalledWith({
        where: { id: mockImportId },
        data: {
          status: 'completed',
          totalRows: 2,
          processedRows: 2,
          errorSummary: {
            failed_rows_count: 0,
            failures: [],
          },
        },
      });
    });

    it('should collect individual row failures into errorSummary and successfully complete partial imports', async () => {
      const csvContent = [
        'userId,type,key,value,properties',
        `,event,purchase,,{"amount":100}`,
        `${mockUserId},invalid_type,plan,premium,`,
        `${mockUserId},attribute,plan,premium,`,
      ].join('\n');

      const jobMock = {
        data: {
          importJobId: mockImportId,
          tenantId: mockTenantId,
          csvContent,
          requestId: 'req-async-999',
          timestamp: 'ts-async-999',
        },
      } as Job;

      await processor.process(jobMock);

      expect(prismaMock.importJob.update).toHaveBeenLastCalledWith({
        where: { id: mockImportId },
        data: {
          status: 'completed',
          totalRows: 3,
          processedRows: 1,
          errorSummary: {
            failed_rows_count: 2,
            failures: [
              { row: 1, reason: "Missing required field: 'userId'" },
              { row: 2, reason: "Invalid type 'invalid_type': must be 'event' or 'attribute'" },
            ],
          },
        },
      });
    });

    it('should set job to failed state on fatal structure/parse exceptions', async () => {
      const jobMock = {
        data: {
          importJobId: mockImportId,
          tenantId: mockTenantId,
          csvContent: null as any,
          requestId: 'req-async-fatal',
          timestamp: 'ts-async-fatal',
        },
      } as Job;

      await processor.process(jobMock);

      expect(prismaMock.importJob.update).toHaveBeenLastCalledWith({
        where: { id: mockImportId },
        data: {
          status: 'failed',
          errorSummary: {
            failed_rows_count: 0,
            failures: [
              { row: 0, reason: expect.stringContaining('Fatal parse error') },
            ],
          },
        },
      });
    });
  });

  describe('evaluateSegment - Database Integration Tests', () => {
    let realPrisma: PrismaService;
    let realService: IngestionService;

    const mockTenantA = '11111111-1111-1111-1111-111111111111';
    const mockTenantB = '88888888-8888-8888-8888-888888888888';

    const userA = '22222222-2222-2222-2222-22222222222a';
    const userB = '22222222-2222-2222-2222-22222222222b';
    const userC = '22222222-2222-2222-2222-22222222222c';
    const userD = '22222222-2222-2222-2222-22222222222d';

    beforeAll(async () => {
      realPrisma = new PrismaService();
      await realPrisma.$connect();
      const configMock = {
        get: jest.fn().mockReturnValue('{"profile_created":"profile_created"}'),
      } as any;
      realService = new IngestionService(
        realPrisma,
        contextStore,
        loggerMock,
        httpClientMock,
        configMock,
        csvQueueMock,
        profileEventsQueueMock
      );
    });

    afterAll(async () => {
      await realPrisma.event.deleteMany({
        where: { tenantId: { in: [mockTenantA, mockTenantB] } },
      });
      await realPrisma.attribute.deleteMany({
        where: { tenantId: { in: [mockTenantA, mockTenantB] } },
      });
      await realPrisma.$disconnect();
    });

    beforeEach(async () => {
      await realPrisma.event.deleteMany({
        where: { tenantId: { in: [mockTenantA, mockTenantB] } },
      });
      await realPrisma.attribute.deleteMany({
        where: { tenantId: { in: [mockTenantA, mockTenantB] } },
      });

      // Seed attributes
      // User A (Gold, Alice, age 25)
      await realPrisma.attribute.createMany({
        data: [
          { tenantId: mockTenantA, userId: userA, key: 'plan', value: 'gold' },
          { tenantId: mockTenantA, userId: userA, key: 'name', value: 'Alice' },
          { tenantId: mockTenantA, userId: userA, key: 'age', value: '25' },
        ],
      });
      // User B (Premium, Bob, age 40)
      await realPrisma.attribute.createMany({
        data: [
          { tenantId: mockTenantA, userId: userB, key: 'plan', value: 'premium' },
          { tenantId: mockTenantA, userId: userB, key: 'name', value: 'Bob' },
          { tenantId: mockTenantA, userId: userB, key: 'age', value: '40' },
        ],
      });
      // User C (Gold, Charlie, age 35)
      await realPrisma.attribute.createMany({
        data: [
          { tenantId: mockTenantA, userId: userC, key: 'plan', value: 'gold' },
          { tenantId: mockTenantA, userId: userC, key: 'name', value: 'Charlie' },
          { tenantId: mockTenantA, userId: userC, key: 'age', value: '35' },
        ],
      });
      // User D (Gold, David, age 25 - Tenant B)
      await realPrisma.attribute.createMany({
        data: [
          { tenantId: mockTenantB, userId: userD, key: 'plan', value: 'gold' },
          { tenantId: mockTenantB, userId: userD, key: 'name', value: 'David' },
          { tenantId: mockTenantB, userId: userD, key: 'age', value: '25' },
        ],
      });

      // Seed events
      // User A: purchase 5 days ago, amount: 120
      await realPrisma.event.create({
        data: {
          tenantId: mockTenantA,
          userId: userA,
          eventName: 'purchase',
          source: 'api',
          occurredAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
          properties: { amount: 120 },
        },
      });
      // User B: purchase 40 days ago, amount: 150
      await realPrisma.event.create({
        data: {
          tenantId: mockTenantA,
          userId: userB,
          eventName: 'purchase',
          source: 'api',
          occurredAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
          properties: { amount: 150 },
        },
      });
      // User C: click 2 days ago, button: login
      await realPrisma.event.create({
        data: {
          tenantId: mockTenantA,
          userId: userC,
          eventName: 'click',
          source: 'api',
          occurredAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
          properties: { target: 'login' },
        },
      });
      // User D: purchase 5 days ago, amount: 120 (Tenant B)
      await realPrisma.event.create({
        data: {
          tenantId: mockTenantB,
          userId: userD,
          eventName: 'purchase',
          source: 'api',
          occurredAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
          properties: { amount: 120 },
        },
      });
    });

    it('should evaluate attribute-only tree matching exact user IDs', async () => {
      const tree = {
        type: 'attribute',
        field: 'plan',
        operator: 'equals',
        value: 'gold',
      };

      const result = await realService.evaluateSegment(mockTenantA, { filterDefinition: tree });
      expect(result.userIds.sort()).toEqual([userA, userC].sort());
      expect(result.totalMatched).toBe(2);
    });

    it('should evaluate event-only tree matching exact user IDs', async () => {
      const tree = {
        type: 'event',
        eventName: 'purchase',
        withinDays: 30,
      };

      const result = await realService.evaluateSegment(mockTenantA, { filterDefinition: tree });
      expect(result.userIds).toEqual([userA]);
      expect(result.totalMatched).toBe(1);
    });

    it('should evaluate mixed AND/OR tree matching exact user IDs', async () => {
      // AND( plan = 'gold', OR( age > 30, purchase in last 10 days ) )
      const tree = {
        condition: 'AND',
        rules: [
          { type: 'attribute', field: 'plan', operator: 'equals', value: 'gold' },
          {
            condition: 'OR',
            rules: [
              { type: 'attribute', field: 'age', operator: 'greater_than', value: 30 },
              { type: 'event', eventName: 'purchase', withinDays: 10 },
            ],
          },
        ],
      };

      const result = await realService.evaluateSegment(mockTenantA, { filterDefinition: tree });
      expect(result.userIds.sort()).toEqual([userA, userC].sort());
      expect(result.totalMatched).toBe(2);
    });

    it('should enforce tenant isolation (users from tenant A are never matched on tenant B queries)', async () => {
      const tree = {
        type: 'attribute',
        field: 'plan',
        operator: 'equals',
        value: 'gold',
      };

      const result = await realService.evaluateSegment(mockTenantB, { filterDefinition: tree });
      expect(result.userIds).toEqual([userD]);
      expect(result.totalMatched).toBe(1);
    });

    it('should reject filter tree exceeding depth cap of 5', async () => {
      const buildDeepTree = (depth: number): any => {
        if (depth === 0) return { type: 'attribute', field: 'plan', operator: 'equals', value: 'gold' };
        return { condition: 'AND', rules: [buildDeepTree(depth - 1)] };
      };

      const invalidTree = buildDeepTree(6);
      await expect(
        realService.evaluateSegment(mockTenantA, { filterDefinition: invalidTree })
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject filter tree exceeding leaf cap of 50', async () => {
      const rules = Array.from({ length: 51 }, () => ({
        type: 'attribute',
        field: 'plan',
        operator: 'equals',
        value: 'gold',
      }));
      const invalidTree = { condition: 'OR', rules };

      await expect(
        realService.evaluateSegment(mockTenantA, { filterDefinition: invalidTree })
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Canonical System Event Naming & Discovery', () => {
    it('should return the correct system events map via discovery endpoint', async () => {
      const result = await controller.getSystemEvents();
      expect(result).toEqual({
        events: {
          profile_created: 'profile_created',
          login: 'login',
          logout: 'logout',
          consent_updated: 'consent_updated',
        },
      });
    });

    it('should ingest a canonical event like login identically to any other ordinary event without side effects', async () => {
      const dto = {
        eventName: 'login',
        userId: mockUserId,
        source: EventSource.API,
        occurredAt: new Date().toISOString(),
        properties: { device: 'web' },
      };

      prismaMock.event.create.mockResolvedValue({ id: 'login-evt-123', ...dto });

      const result = await controller.ingestEvent({ tenantId: mockTenantId }, dto);

      expect(prismaMock.event.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          userId: mockUserId,
          eventName: 'login',
          source: EventSource.API,
          occurredAt: expect.any(Date),
          properties: { device: 'web' },
        },
      });
      expect(result.id).toBe('login-evt-123');
    });
  });

  describe('Reserved Profile & Consent Events (ingestion-service)', () => {
    beforeEach(() => {
      process.env.MAX_EVENT_PAYLOAD_BYTES = '51200';
    });

    it('should reject profile_create if email is invalid', async () => {
      const dto = {
        eventName: ReservedEventName.PROFILE_CREATE,
        userId: mockUserId,
        source: EventSource.SDK_WEB,
        occurredAt: new Date().toISOString(),
        properties: { email: 'invalid-email' },
      };

      await expect(
        controller.ingestEvent({ tenantId: mockTenantId }, dto as any)
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.event.create).not.toHaveBeenCalled();
      expect(profileEventsQueueMock.add).not.toHaveBeenCalled();
    });

    it('should reject consent_update if properties is missing or invalid', async () => {
      const dtoMissing = {
        eventName: ReservedEventName.CONSENT_UPDATE,
        userId: mockUserId,
        source: EventSource.SDK_WEB,
        occurredAt: new Date().toISOString(),
      };

      await expect(
        controller.ingestEvent({ tenantId: mockTenantId }, dtoMissing as any)
      ).rejects.toThrow(BadRequestException);

      const dtoInvalidChannel = {
        eventName: ReservedEventName.CONSENT_UPDATE,
        userId: mockUserId,
        source: EventSource.SDK_WEB,
        occurredAt: new Date().toISOString(),
        properties: { channel: 'invalid_channel', status: ConsentStatus.OPTED_IN },
      };

      await expect(
        controller.ingestEvent({ tenantId: mockTenantId }, dtoInvalidChannel as any)
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.event.create).not.toHaveBeenCalled();
      expect(profileEventsQueueMock.add).not.toHaveBeenCalled();
    });

    it('should persist profile_create event and enqueue job onto profile-events with URC context', async () => {
      contextStore.enterWith({ requestId: 'req-urc-123', timestamp: '2026-09-12T10:00:00.000Z' });
      const dto = {
        eventName: ReservedEventName.PROFILE_CREATE,
        userId: mockUserId,
        source: EventSource.SDK_WEB,
        occurredAt: new Date().toISOString(),
        properties: {
          email: 'jane@example.com',
          name: 'Jane Doe',
          phone: '+1-555-0100',
          attributes: { plan: 'premium', country: 'US' },
        },
      };

      const createdEvent = { id: 'evt-profile-create-1', ...dto };
      prismaMock.event.create.mockResolvedValue(createdEvent);

      const result = await controller.ingestEvent({ tenantId: mockTenantId }, dto as any);

      expect(prismaMock.event.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          userId: mockUserId,
          eventName: ReservedEventName.PROFILE_CREATE,
          source: EventSource.SDK_WEB,
          occurredAt: expect.any(Date),
          properties: dto.properties,
        },
      });

      expect(profileEventsQueueMock.add).toHaveBeenCalledWith(
        ReservedEventName.PROFILE_CREATE,
        {
          tenantId: mockTenantId,
          userId: mockUserId,
          eventName: ReservedEventName.PROFILE_CREATE,
          properties: dto.properties,
          requestId: 'req-urc-123',
          timestamp: '2026-09-12T10:00:00.000Z',
        },
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
        }
      );

      expect(result.id).toBe('evt-profile-create-1');
    });

    it('should persist consent_update event and enqueue to profile-events queue', async () => {
      const dto = {
        eventName: ReservedEventName.CONSENT_UPDATE,
        userId: mockUserId,
        source: EventSource.SDK_WEB,
        occurredAt: new Date().toISOString(),
        properties: {
          channel: ConsentChannel.EMAIL,
          status: ConsentStatus.OPTED_OUT,
          updatedReason: 'User clicked unsubscribe in email footer',
        },
      };

      const createdEvent = { id: 'evt-consent-1', ...dto };
      prismaMock.event.create.mockResolvedValue(createdEvent);

      const result = await controller.ingestEvent({ tenantId: mockTenantId }, dto as any);

      expect(prismaMock.event.create).toHaveBeenCalled();
      expect(profileEventsQueueMock.add).toHaveBeenCalledWith(
        ReservedEventName.CONSENT_UPDATE,
        expect.objectContaining({
          tenantId: mockTenantId,
          userId: mockUserId,
          eventName: ReservedEventName.CONSENT_UPDATE,
          properties: dto.properties,
        }),
        expect.any(Object)
      );
      expect(result.id).toBe('evt-consent-1');
    });

    it('should log error but return 201 with persisted event if queue enqueue fails', async () => {
      profileEventsQueueMock.add.mockRejectedValueOnce(new Error('Redis connection failure'));

      const dto = {
        eventName: ReservedEventName.PROFILE_UPDATE,
        userId: mockUserId,
        source: EventSource.SDK_WEB,
        occurredAt: new Date().toISOString(),
        properties: { name: 'Jane Updated' },
      };

      const createdEvent = { id: 'evt-prof-update-1', ...dto };
      prismaMock.event.create.mockResolvedValue(createdEvent);

      const result = await controller.ingestEvent({ tenantId: mockTenantId }, dto as any);

      expect(prismaMock.event.create).toHaveBeenCalled();
      expect(profileEventsQueueMock.add).toHaveBeenCalled();
      expect(loggerMock.customLog).toHaveBeenCalledWith(
        'error',
        'ingestion-service',
        'IngestionService.createEvent',
        expect.stringContaining('Failed to enqueue profile event: Redis connection failure'),
        expect.objectContaining({ tenantId: mockTenantId, userId: mockUserId, eventName: ReservedEventName.PROFILE_UPDATE })
      );
      expect(result.id).toBe('evt-prof-update-1');
    });

    it('should not enqueue to profile-events for standard behavioral events', async () => {
      const dto = {
        eventName: 'purchase_completed',
        userId: mockUserId,
        source: EventSource.SDK_WEB,
        occurredAt: new Date().toISOString(),
        properties: { amount: 99.99 },
      };

      const createdEvent = { id: 'evt-purchase-1', ...dto };
      prismaMock.event.create.mockResolvedValue(createdEvent);

      const result = await controller.ingestEvent({ tenantId: mockTenantId }, dto as any);

      expect(prismaMock.event.create).toHaveBeenCalled();
      expect(profileEventsQueueMock.add).not.toHaveBeenCalled();
      expect(result.id).toBe('evt-purchase-1');
    });
  });
});

