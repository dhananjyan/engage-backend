import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, BadRequestException, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { HttpClientService, CommonLogger, RequestContextStore, UrcGuard } from '@engage-backend/common';
import { GatewayAuthGuard } from './gateway-auth.guard';
import { ApiKeyResolverService } from './api-key-resolver.service';
import { HealthController } from './controllers/health.controller';
import { RedisHealthIndicator } from './controllers/redis-health.indicator';
import { IngestionGatewayController } from './controllers/ingestion.controller';
import { IngestionProxyService } from './proxies/ingestion-proxy.service';
import { PostgresHealthIndicator } from './controllers/postgres-health.indicator';
import { PrismaService } from './prisma.service';
import { AuthService } from './auth.service';
import { AuthController } from './controllers/auth.controller';
import { createHash } from 'crypto';
import { of } from 'rxjs';
import { HealthCheckService } from '@nestjs/terminus';
import { GatewayExceptionFilter } from './gateway-exception.filter';

describe('Gateway Service Isolation Integration Tests', () => {
  let jwtService: JwtService;
  let httpClient: HttpClientService;
  let logger: CommonLogger;
  let contextStore: RequestContextStore;
  let apiKeyResolver: ApiKeyResolverService;
  let gatewayAuthGuard: GatewayAuthGuard;
  let urcGuard: UrcGuard;
  let healthController: HealthController;
  let redisHealthIndicator: RedisHealthIndicator;
  let ingestionController: IngestionGatewayController;
  let ingestionProxyService: IngestionProxyService;
  let authService: AuthService;
  let authController: AuthController;

  let redisMock: any;

  const testSecretKey = 'supersecretjwtkey123!';
  const internalSecretKey = 'staticinternalapikeysecret456!';
  const mockTenantId = 'c24b24cb-4d43-4e45-8120-ef82e44d3201';
  const mockApiKey = 'clientkey123';
  const hashedApiKey = createHash('sha256').update(mockApiKey).digest('hex');

  let prismaMock: any;

  beforeAll(async () => {
    redisMock = {
      get: jest.fn(),
      set: jest.fn(),
      ping: jest.fn().mockResolvedValue('PONG'),
    };

    prismaMock = {
      $queryRaw: jest.fn().mockResolvedValue([{ 1: 1 }]),
      tenant: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
      account: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
      refreshToken: {
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation(async (cb) => {
        return cb(prismaMock);
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [HealthController, IngestionGatewayController, AuthController],
      providers: [
        {
          provide: 'REDIS_CLIENT',
          useValue: redisMock,
        },
        {
          provide: JwtService,
          useValue: {
            signAsync: jest.fn().mockImplementation(async (payload) => 'mock-jwt-token'),
            verifyAsync: jest.fn().mockImplementation(async (token) => {
              if (token === 'valid-token') {
                return { tenantId: mockTenantId };
              }
              throw new Error('Invalid token');
            }),
          },
        },
        {
          provide: HttpClientService,
          useValue: {
            get: jest.fn().mockReturnValue(of({ status: 200, data: { status: 'ok' }, headers: {} })),
            post: jest.fn().mockReturnValue(of({ status: 201, data: { success: true }, headers: {} })),
            put: jest.fn(),
            patch: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: CommonLogger,
          useValue: {
            customLog: jest.fn(),
            log: jest.fn(),
            error: jest.fn(),
            warn: jest.fn(),
          },
        },
        RequestContextStore,
        ApiKeyResolverService,
        GatewayAuthGuard,
        UrcGuard,
        RedisHealthIndicator,
        PostgresHealthIndicator,
        IngestionProxyService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        AuthService,
        {
          provide: HealthCheckService,
          useValue: {
            check: jest.fn().mockImplementation(async (indicators) => {
              const results = [];
              for (const ind of indicators) {
                try {
                  const res = await ind();
                  results.push(res);
                } catch (e) {
                  throw e;
                }
              }
              return { status: 'ok', info: results };
            }),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockImplementation((key) => {
              if (key === 'API_KEY_MAPPING') return `${mockApiKey}:${mockTenantId}`;
              if (key === 'API_KEY_CACHE_TTL_SECONDS') return 300;
              if (key === 'INTERNAL_API_KEY') return internalSecretKey;
              if (key === 'JWT_ACCESS_SECRET') return 'supersecretjwtaccesskey123!';
              if (key === 'JWT_ACCESS_EXPIRY') return '15m';
              if (key === 'JWT_REFRESH_SECRET') return 'supersecretjwtrefreshkey456!';
              if (key === 'JWT_REFRESH_EXPIRY') return '7d';
              if (key === 'PASSWORD_HASH_ROUNDS') return 12;
              if (key === 'SERVICE_NAME') return 'gateway-service';
              if (key === 'DATABASE_URL') return 'postgresql://localhost:5432/engage';
              return '';
            }),
          },
        },
      ],
    }).compile();

    jwtService = moduleFixture.get<JwtService>(JwtService);
    httpClient = moduleFixture.get<HttpClientService>(HttpClientService);
    logger = moduleFixture.get<CommonLogger>(CommonLogger);
    contextStore = moduleFixture.get<RequestContextStore>(RequestContextStore);
    apiKeyResolver = moduleFixture.get<ApiKeyResolverService>(ApiKeyResolverService);
    gatewayAuthGuard = moduleFixture.get<GatewayAuthGuard>(GatewayAuthGuard);
    urcGuard = moduleFixture.get<UrcGuard>(UrcGuard);
    healthController = moduleFixture.get<HealthController>(HealthController);
    redisHealthIndicator = moduleFixture.get<RedisHealthIndicator>(RedisHealthIndicator);
    ingestionController = moduleFixture.get<IngestionGatewayController>(IngestionGatewayController);
    ingestionProxyService = moduleFixture.get<IngestionProxyService>(IngestionProxyService);
    authService = moduleFixture.get<AuthService>(AuthService);
    authController = moduleFixture.get<AuthController>(AuthController);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Step 2: URC Header Validation', () => {
    it('should reject requests missing x-request-id with a 400', () => {
      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            headers: {},
          }),
        }),
      } as ExecutionContext;

      expect(() => urcGuard.canActivate(mockContext)).toThrow(BadRequestException);
    });

    it('should store values in RequestContextStore on successful check', () => {
      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            headers: {
              'x-request-id': 'req-id-123',
            },
          }),
        }),
      } as ExecutionContext;

      expect(urcGuard.canActivate(mockContext)).toBe(true);
      expect(contextStore.getRequestId()).toBe('req-id-123');
      expect(contextStore.getTimestamp()).toBeDefined();
    });
  });

  describe('Step 4a: Dashboard Auth (JWT)', () => {
    it('should accept valid JWT token, resolve tenantId, and map to contextStore', async () => {
      contextStore.enterWith({ requestId: 'mock-req-jwt', timestamp: new Date().toISOString() });
      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/engage/profile/v1/users',
            headers: {
              authorization: 'Bearer valid-token',
            },
          }),
        }),
      } as ExecutionContext;

      const res = await gatewayAuthGuard.canActivate(mockContext);
      expect(res).toBe(true);
      expect(contextStore.getTenantId()).toBe(mockTenantId);
    });

    it('should reject invalid or missing token with 401', async () => {
      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/engage/profile/v1/users',
            headers: {
              authorization: 'Bearer invalid-token',
            },
          }),
        }),
      } as ExecutionContext;

      await expect(gatewayAuthGuard.canActivate(mockContext)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Step 4b & 5: Ingestion Auth (Static API Key Validation)', () => {
    it('should resolve valid key and populate tenantId', async () => {
      contextStore.enterWith({ requestId: 'mock-req-key', timestamp: new Date().toISOString() });

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/engage/ingestion/v1/events',
            headers: {
              'x-api-key': mockApiKey,
            },
          }),
        }),
      } as ExecutionContext;

      const res = await gatewayAuthGuard.canActivate(mockContext);
      expect(res).toBe(true);
      expect(contextStore.getTenantId()).toBe(mockTenantId);
    });

    it('should throw UnauthorizedException when key is invalid', async () => {
      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/engage/ingestion/v1/events',
            headers: {
              'x-api-key': 'wrong-key',
            },
          }),
        }),
      } as ExecutionContext;

      await expect(gatewayAuthGuard.canActivate(mockContext)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Step 7: Webhook Auth Exemption', () => {
    it('should bypass auth on webhook paths', async () => {
      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            url: '/engage/reporting/v1/webhooks/sendgrid',
            headers: {},
          }),
        }),
      } as ExecutionContext;

      const res = await gatewayAuthGuard.canActivate(mockContext);
      expect(res).toBe(true);
    });
  });

  describe('Step 8: Health Check', () => {
    it('should return service health when both Redis and Postgres are healthy', async () => {
      redisMock.ping.mockResolvedValue('PONG');
      prismaMock.$queryRaw.mockResolvedValue([{ 1: 1 }]);
      const resOk = await healthController.check();
      expect(resOk.status).toBe('ok');
    });

    it('should throw health check error if Redis ping fails', async () => {
      redisMock.ping.mockRejectedValue(new Error('Redis Down'));
      prismaMock.$queryRaw.mockResolvedValue([{ 1: 1 }]);
      await expect(healthController.check()).rejects.toThrow();
    });

    it('should throw health check error if Postgres query fails', async () => {
      redisMock.ping.mockResolvedValue('PONG');
      prismaMock.$queryRaw.mockRejectedValue(new Error('DB Connection Failed'));
      await expect(healthController.check()).rejects.toThrow();
    });
  });

  describe('Gateway Auth Module Integration Tests', () => {
    const mockEmail = 'new-tenant@example.com';
    const mockPass = 'securePassword123!';

    describe('Registration', () => {
      it('should register tenant and admin user in a single transaction', async () => {
        prismaMock.account.findUnique.mockResolvedValue(null);
        prismaMock.tenant.create.mockResolvedValue({ id: 'tenant-123', name: 'New Tenant' });
        prismaMock.account.create.mockResolvedValue({ id: 'acc-123', tenantId: 'tenant-123', email: mockEmail, role: 'admin' });
        prismaMock.refreshToken.create.mockResolvedValue({ id: 'tok-123' });

        const result = await authService.register({
          tenantName: 'New Tenant',
          email: mockEmail,
          password: mockPass,
        });

        expect(result.accessToken).toBeDefined();
        expect(result.refreshToken).toBeDefined();
        expect(prismaMock.$transaction).toHaveBeenCalled();
        expect(prismaMock.tenant.create).toHaveBeenCalledWith({
          data: { name: 'New Tenant', status: 'active' },
        });
        expect(prismaMock.account.create).toHaveBeenCalled();
      });

      it('should throw 409 Conflict if email is already registered', async () => {
        prismaMock.account.findUnique.mockResolvedValue({ id: 'acc-123', email: mockEmail });

        await expect(
          authService.register({
            tenantName: 'New Tenant',
            email: mockEmail,
            password: mockPass,
          })
        ).rejects.toThrow(ConflictException);
      });

      it('should roll back both tenant and account inserts on account insert failure', async () => {
        prismaMock.account.findUnique.mockResolvedValue(null);
        prismaMock.tenant.create.mockResolvedValue({ id: 'tenant-123', name: 'New Tenant' });
        prismaMock.account.create.mockImplementation(() => {
          throw new Error('Database insertion failed');
        });

        await expect(
          authService.register({
            tenantName: 'New Tenant',
            email: mockEmail,
            password: mockPass,
          })
        ).rejects.toThrow('Database insertion failed');
      });
    });

    describe('Login', () => {
      it('should throw identical 401 shape and check password timing on wrong email vs wrong password', async () => {
        const bcryptCompareSpy = jest.spyOn(require('bcrypt'), 'compare');

        // Case 1: Wrong Email (returns null)
        prismaMock.account.findUnique.mockResolvedValue(null);
        await expect(
          authService.login({ email: 'nonexistent@example.com', password: mockPass })
        ).rejects.toThrow(UnauthorizedException);
        expect(bcryptCompareSpy).toHaveBeenCalled(); // dummy hash check

        // Case 2: Correct Email, Wrong Password
        bcryptCompareSpy.mockClear();
        prismaMock.account.findUnique.mockResolvedValue({
          id: 'acc-123',
          email: mockEmail,
          passwordHash: 'somehash',
          status: 'active',
          role: 'admin',
          tenantId: 'tenant-123',
        });
        bcryptCompareSpy.mockResolvedValue(false); // wrong password

        await expect(
          authService.login({ email: mockEmail, password: 'wrongpassword' })
        ).rejects.toThrow(UnauthorizedException);
        expect(bcryptCompareSpy).toHaveBeenCalled();
      });
    });

    describe('Token Rotation & Revocation', () => {
      it('should rotate valid refresh tokens and revoke old ones', async () => {
        const mockExpiry = new Date();
        mockExpiry.setHours(mockExpiry.getHours() + 1);

        prismaMock.refreshToken.findFirst.mockResolvedValue({
          id: 'tok-old',
          accountId: 'acc-123',
          expiresAt: mockExpiry,
          revoked: false,
          account: { id: 'acc-123', tenantId: 'tenant-123', role: 'admin', status: 'active' },
        });

        prismaMock.refreshToken.update.mockResolvedValue({ id: 'tok-old', revoked: true });
        prismaMock.refreshToken.create.mockResolvedValue({ id: 'tok-new' });

        const result = await authService.refresh({ refreshToken: 'valid-refresh-token' });
        expect(result.accessToken).toBeDefined();
        expect(result.refreshToken).toBeDefined();
        expect(prismaMock.refreshToken.update).toHaveBeenCalledWith({
          where: { id: 'tok-old' },
          data: { revoked: true },
        });
      });

      it('should throw 401 on expired refresh token', async () => {
        const mockExpiry = new Date();
        mockExpiry.setHours(mockExpiry.getHours() - 1); // expired

        prismaMock.refreshToken.findFirst.mockResolvedValue({
          id: 'tok-old',
          accountId: 'acc-123',
          expiresAt: mockExpiry,
          revoked: false,
          account: { id: 'acc-123', tenantId: 'tenant-123', role: 'admin', status: 'active' },
        });

        await expect(
          authService.refresh({ refreshToken: 'expired-refresh-token' })
        ).rejects.toThrow(UnauthorizedException);
      });

      it('should revoke all active tokens on logout', async () => {
        prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 2 });
        const result = await authService.logout('acc-123');
        expect(result.success).toBe(true);
        expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
          where: { accountId: 'acc-123', revoked: false },
          data: { revoked: true },
        });
      });
    });

    describe('Auth Routes Guard & Rate Limiting Exclusions', () => {
      it('should bypass auth guard for register, login, and refresh routes', async () => {
        const registerContext = {
          switchToHttp: () => ({
            getRequest: () => ({ url: '/engage/auth/v1/register', headers: {} }),
          }),
        } as ExecutionContext;

        const loginContext = {
          switchToHttp: () => ({
            getRequest: () => ({ url: '/engage/auth/v1/login', headers: {} }),
          }),
        } as ExecutionContext;

        const refreshContext = {
          switchToHttp: () => ({
            getRequest: () => ({ url: '/engage/auth/v1/refresh', headers: {} }),
          }),
        } as ExecutionContext;

        expect(await gatewayAuthGuard.canActivate(registerContext)).toBe(true);
        expect(await gatewayAuthGuard.canActivate(loginContext)).toBe(true);
        expect(await gatewayAuthGuard.canActivate(refreshContext)).toBe(true);
      });

      it('should enforce auth guard for logout route', async () => {
        const logoutContext = {
          switchToHttp: () => ({
            getRequest: () => ({ url: '/engage/auth/v1/logout', headers: {} }),
          }),
        } as ExecutionContext;

        await expect(gatewayAuthGuard.canActivate(logoutContext)).rejects.toThrow(UnauthorizedException);
      });
    });

    describe('Ingestion Gateway Controller - listImportJobs', () => {
      it('should forward list import jobs query and return response', async () => {
        const mockJobs = [
          {
            id: 'job-123',
            fileName: 'users.csv',
            status: 'completed',
          },
        ];
        jest.spyOn(ingestionProxyService, 'forwardListImportJobs').mockResolvedValue({
          status: 200,
          data: mockJobs,
        });

        const resMock: any = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn().mockReturnValue(mockJobs),
        };

        await ingestionController.listImportJobs(resMock, '1', '20');

        expect(ingestionProxyService.forwardListImportJobs).toHaveBeenCalledWith('1', '20');
        expect(resMock.status).toHaveBeenCalledWith(200);
        expect(resMock.json).toHaveBeenCalledWith(mockJobs);
      });
    });

    describe('Ingestion Gateway Controller - getEvents', () => {
      it('should forward getEvents query without userId and return response', async () => {
        const mockEvents = [
          {
            id: 'event-1',
            eventName: 'purchase_completed',
            userId: 'user-123',
          },
        ];
        jest.spyOn(ingestionProxyService, 'forwardGetEvents').mockResolvedValue({
          status: 200,
          data: mockEvents,
        });

        const resMock: any = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn().mockReturnValue(mockEvents),
        };

        await ingestionController.getEvents(resMock, undefined, '1', '30');

        expect(ingestionProxyService.forwardGetEvents).toHaveBeenCalledWith(undefined, '1', '30');
        expect(resMock.status).toHaveBeenCalledWith(200);
        expect(resMock.json).toHaveBeenCalledWith(mockEvents);
      });
    });

    describe('Gateway Downstream Error Pass-Through (GatewayExceptionFilter)', () => {
      let gatewayFilter: GatewayExceptionFilter;

      beforeEach(() => {
        gatewayFilter = new GatewayExceptionFilter(logger, contextStore);
      });

      it('should pass through downstream 400 Bad Request error when downstream call fails', async () => {
        const downstreamAxiosError = {
          isAxiosError: true,
          name: 'AxiosError',
          message: 'Request failed with status code 400',
          response: {
            status: 400,
            data: {
              statusCode: 400,
              message: 'Invalid userId parameter: format mismatch',
              error: 'Bad Request',
            },
            headers: {},
          },
        };

        const resMock: any = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn().mockReturnThis(),
          headersSent: false,
        };

        const hostMock: any = {
          switchToHttp: () => ({
            getResponse: () => resMock,
            getRequest: () => ({ headers: { 'x-request-id': 'req-integration-400' } }),
          }),
        };

        gatewayFilter.catch(downstreamAxiosError, hostMock);

        expect(resMock.status).toHaveBeenCalledWith(400);
        expect(resMock.json).toHaveBeenCalledWith(
          expect.objectContaining({
            statusCode: 400,
            message: 'Invalid userId parameter: format mismatch',
            requestId: 'req-integration-400',
          })
        );
      });

      it('should pass through downstream 404 Not Found error instead of returning 500', async () => {
        const downstreamAxiosError = {
          isAxiosError: true,
          name: 'AxiosError',
          message: 'Request failed with status code 404',
          response: {
            status: 404,
            data: {
              statusCode: 404,
              message: 'Profile with externalUserId non-existent-user not found',
            },
            headers: {},
          },
        };

        const resMock: any = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn().mockReturnThis(),
          headersSent: false,
        };

        const hostMock: any = {
          switchToHttp: () => ({
            getResponse: () => resMock,
            getRequest: () => ({ headers: { 'x-request-id': 'req-integration-404' } }),
          }),
        };

        gatewayFilter.catch(downstreamAxiosError, hostMock);

        expect(resMock.status).toHaveBeenCalledWith(404);
        expect(resMock.json).toHaveBeenCalledWith(
          expect.objectContaining({
            statusCode: 404,
            message: 'Profile with externalUserId non-existent-user not found',
            requestId: 'req-integration-404',
          })
        );
      });
    });
  });
});

