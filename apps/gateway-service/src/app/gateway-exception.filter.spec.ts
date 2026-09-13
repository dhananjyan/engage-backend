import { ArgumentsHost, HttpException, HttpStatus, BadRequestException } from '@nestjs/common';
import { AxiosError } from 'axios';
import { GatewayExceptionFilter } from './gateway-exception.filter';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';

describe('GatewayExceptionFilter', () => {
  let filter: GatewayExceptionFilter;
  let loggerMock: jest.Mocked<CommonLogger>;
  let contextStore: RequestContextStore;
  let responseMock: any;
  let hostMock: ArgumentsHost;

  beforeEach(() => {
    loggerMock = {
      customLog: jest.fn(),
      log: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
    } as any;

    contextStore = new RequestContextStore();
    jest.spyOn(contextStore, 'get').mockReturnValue({
      requestId: 'test-req-123',
      timestamp: '2026-09-13T08:00:00.000Z',
    });

    filter = new GatewayExceptionFilter(loggerMock, contextStore);

    responseMock = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      headersSent: false,
    };

    hostMock = {
      switchToHttp: () => ({
        getResponse: () => responseMock,
        getRequest: () => ({}),
      }),
    } as any;
  });

  describe('Downstream Axios errors with response', () => {
    it('should pass through downstream 400 Bad Request status code and error message', () => {
      const downstreamData = {
        statusCode: 400,
        message: 'Invalid event payload: name is required',
        requestId: 'downstream-req-456',
        timestamp: '2026-09-13T08:00:01.000Z',
      };

      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        message: 'Request failed with status code 400',
        response: {
          status: 400,
          data: downstreamData,
          headers: {},
        },
        config: { url: 'http://localhost:3001/engage/ingestion/v1/events', method: 'post' },
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(400);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          message: 'Invalid event payload: name is required',
          requestId: 'downstream-req-456',
        })
      );
    });

    it('should pass through downstream 404 Not Found status code and error message', () => {
      const downstreamData = {
        statusCode: 404,
        message: 'Profile with externalUserId non-existent-user not found',
      };

      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        message: 'Request failed with status code 404',
        response: {
          status: 404,
          data: downstreamData,
          headers: {},
        },
        config: { url: 'http://localhost:3002/engage/profile/v1/users/non-existent-user', method: 'get' },
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(404);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 404,
          message: 'Profile with externalUserId non-existent-user not found',
          requestId: 'test-req-123',
        })
      );
    });

    it('should format array message from downstream validation errors', () => {
      const downstreamData = {
        statusCode: 400,
        message: ['email must be an email', 'phone must be a valid phone number'],
        error: 'Bad Request',
      };

      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        message: 'Request failed with status code 400',
        response: {
          status: 400,
          data: downstreamData,
          headers: {},
        },
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(400);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          message: 'email must be an email, phone must be a valid phone number',
        })
      );
    });

    it('should pass through downstream 409 Conflict', () => {
      const downstreamData = {
        statusCode: 409,
        message: 'User is suppressed on email channel',
      };

      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        message: 'Request failed with status code 409',
        response: {
          status: 409,
          data: downstreamData,
          headers: {},
        },
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(409);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 409,
          message: 'User is suppressed on email channel',
        })
      );
    });

    it('should handle downstream string error body', () => {
      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        message: 'Request failed with status code 403',
        response: {
          status: 403,
          data: 'Access Denied to Resource',
          headers: {},
        },
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(403);
      expect(responseMock.json).toHaveBeenCalledWith({
        statusCode: 403,
        message: 'Access Denied to Resource',
        requestId: 'test-req-123',
        timestamp: '2026-09-13T08:00:00.000Z',
      });
    });

    it('should handle downstream error with error property instead of message', () => {
      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        message: 'Request failed with status code 400',
        response: {
          status: 400,
          data: { error: 'Malformed JSON payload' },
          headers: {},
        },
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(400);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          message: 'Malformed JSON payload',
        })
      );
    });
  });

  describe('Downstream connection failures (no response received)', () => {
    it('should map ECONNABORTED timeout to 504 Gateway Timeout', () => {
      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        code: 'ECONNABORTED',
        message: 'timeout of 5000ms exceeded',
        request: {},
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(HttpStatus.GATEWAY_TIMEOUT);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 504,
          message: expect.stringContaining('Gateway Timeout'),
        })
      );
    });

    it('should map ECONNREFUSED to 502 Bad Gateway', () => {
      const axiosError = {
        isAxiosError: true,
        name: 'AxiosError',
        code: 'ECONNREFUSED',
        message: 'connect ECONNREFUSED 127.0.0.1:3002',
        request: {},
      } as unknown as AxiosError;

      filter.catch(axiosError, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(HttpStatus.BAD_GATEWAY);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 502,
          message: expect.stringContaining('Bad Gateway'),
        })
      );
    });
  });

  describe('Standard NestJS HttpExceptions & Generic Errors', () => {
    it('should handle standard BadRequestException', () => {
      const exception = new BadRequestException('Missing required header: x-request-id');

      filter.catch(exception, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(400);
      expect(responseMock.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          message: 'Missing required header: x-request-id',
        })
      );
    });

    it('should handle generic unhandled Error with 500 Internal Server Error', () => {
      const exception = new Error('Database disk failure');

      filter.catch(exception, hostMock);

      expect(responseMock.status).toHaveBeenCalledWith(500);
      expect(responseMock.json).toHaveBeenCalledWith({
        statusCode: 500,
        message: 'Database disk failure',
        requestId: 'test-req-123',
        timestamp: '2026-09-13T08:00:00.000Z',
      });
    });

    it('should do nothing if headers have already been sent', () => {
      responseMock.headersSent = true;
      const exception = new Error('Late failure after stream write');

      filter.catch(exception, hostMock);

      expect(responseMock.status).not.toHaveBeenCalled();
      expect(responseMock.json).not.toHaveBeenCalled();
    });
  });
});
