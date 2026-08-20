import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, NotFoundException, BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { IngestionController } from './ingestion.controller';
import { IngestionService } from './ingestion.service';
import { PrismaService } from './prisma.service';
import { CsvImportProcessor } from './csv-import.processor';
import { CommonLogger, RequestContextStore, TenantGuard, InternalAuthGuard, HttpClientService } from '@engage-backend/common';
import { of } from 'rxjs';
import { Job } from 'bullmq';
import { EventSource } from '@engage-backend/dto';

describe('Ingestion Service Integration Tests', () => {
  let moduleRef: TestingModule;
  let controller: IngestionController;
  let service: IngestionService;
  let processor: CsvImportProcessor;
  let contextStore: RequestContextStore;

  let prismaMock: any;
  let loggerMock: any;
  let csvQueueMock: any;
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
          provide: HttpClientService,
          useValue: httpClientMock,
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
});
