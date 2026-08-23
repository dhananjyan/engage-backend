import { validateFilterDefinition, SegmentationService } from './segmentation.service';
import { BadRequestException, ServiceUnavailableException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from './prisma.service';
import { CommonLogger } from '@engage-backend/common';
import { IngestionQueryClient } from './ingestion-query.client';

describe('Segmentation Service Tests (Ingestion-Based)', () => {
  describe('Filter Definition Grammar Validation', () => {
    it('should pass on valid attribute and event leaf definitions', () => {
      const valid = {
        condition: 'AND',
        rules: [
          { type: 'attribute', field: 'name', operator: 'contains', value: 'alice' },
          { type: 'attribute', field: 'plan', operator: 'equals', value: 'gold' },
          { type: 'attribute', field: 'attributes.age', operator: 'greater_than', value: 30 },
          { type: 'event', eventName: 'purchase_completed', withinDays: 30 },
          {
            type: 'event',
            eventName: 'click',
            withinDays: 7,
            propertyFilters: [{ property: 'button_id', operator: 'equals', value: 'btn-1' }],
          },
        ],
      };
      expect(() => validateFilterDefinition(valid)).not.toThrow();
    });

    it('should reject non-logical/non-leaf nodes', () => {
      expect(() => validateFilterDefinition(null)).toThrow(BadRequestException);
      expect(() => validateFilterDefinition('string')).toThrow(BadRequestException);
    });

    it('should reject logical nodes with empty or non-array rules', () => {
      expect(() => validateFilterDefinition({ condition: 'AND', rules: {} })).toThrow(BadRequestException);
      expect(() => validateFilterDefinition({ condition: 'AND', rules: [] })).toThrow(BadRequestException);
    });

    it('should reject leaves with missing type key', () => {
      expect(() => validateFilterDefinition({ field: 'name', operator: 'equals', value: 'foo' })).toThrow(BadRequestException);
    });

    it('should reject invalid attribute operator/value type coherence', () => {
      // numeric operator with non-numeric value
      expect(() => validateFilterDefinition({ type: 'attribute', field: 'age', operator: 'greater_than', value: 'thirty' })).toThrow(BadRequestException);
      // contains operator with non-string value
      expect(() => validateFilterDefinition({ type: 'attribute', field: 'name', operator: 'contains', value: 123 })).toThrow(BadRequestException);
      // equals operator with non-primitive value
      expect(() => validateFilterDefinition({ type: 'attribute', field: 'info', operator: 'equals', value: { key: 'val' } })).toThrow(BadRequestException);
    });

    it('should reject invalid event leaf fields', () => {
      // Missing eventName
      expect(() => validateFilterDefinition({ type: 'event', withinDays: 30 })).toThrow(BadRequestException);
      // Invalid withinDays (negative)
      expect(() => validateFilterDefinition({ type: 'event', eventName: 'click', withinDays: -5 })).toThrow(BadRequestException);
      // Invalid propertyFilters (not object array)
      expect(() => validateFilterDefinition({
        type: 'event',
        eventName: 'click',
        withinDays: 5,
        propertyFilters: [{ property: 'foo' }], // missing operator/value
      })).toThrow(BadRequestException);
    });

    it('should reject nesting depth greater than 5', () => {
      const buildDeepTree = (depth: number): any => {
        if (depth === 0) return { type: 'attribute', field: 'name', operator: 'equals', value: 'A' };
        return { condition: 'AND', rules: [buildDeepTree(depth - 1)] };
      };
      const validDeep = buildDeepTree(5);
      const invalidDeep = buildDeepTree(6);

      expect(() => validateFilterDefinition(validDeep)).not.toThrow();
      expect(() => validateFilterDefinition(invalidDeep)).toThrow(BadRequestException);
    });

    it('should reject leaf node count greater than 50', () => {
      const rules = Array.from({ length: 51 }, () => ({ type: 'attribute', field: 'name', operator: 'equals', value: 'A' }));
      const invalidTree = { condition: 'OR', rules };
      expect(() => validateFilterDefinition(invalidTree)).toThrow(BadRequestException);
    });
  });

  describe('SegmentationService Integration Tests', () => {
    let service: SegmentationService;
    let prismaMock: any;
    let ingestionClientMock: any;
    let loggerMock: any;

    const mockTenantId = '11111111-1111-1111-1111-111111111111';
    const mockSegmentId = '33333333-3333-3333-3333-333333333333';

    beforeEach(async () => {
      prismaMock = {
        segment: {
          create: jest.fn(),
          findMany: jest.fn(),
          findFirst: jest.fn(),
          update: jest.fn(),
        },
      };

      ingestionClientMock = {
        evaluateFilter: jest.fn(),
      };

      loggerMock = {
        customLog: jest.fn(),
        log: jest.fn(),
        error: jest.fn(),
        warn: jest.fn(),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          SegmentationService,
          { provide: PrismaService, useValue: prismaMock },
          { provide: IngestionQueryClient, useValue: ingestionClientMock },
          { provide: CommonLogger, useValue: loggerMock },
        ],
      }).compile();

      service = module.get<SegmentationService>(SegmentationService);
    });

    it('should throw NotFoundException if getSegment fails to locate segment', async () => {
      prismaMock.segment.findFirst.mockResolvedValue(null);
      await expect(service.getSegment(mockTenantId, mockSegmentId)).rejects.toThrow(NotFoundException);
    });

    it('should forward evaluation request to ingestion-service and update lastEvaluatedAt on success', async () => {
      const mockSegment = {
        id: mockSegmentId,
        filterDefinition: { type: 'attribute', field: 'name', operator: 'equals', value: 'Alice' },
      };

      prismaMock.segment.findFirst.mockResolvedValue(mockSegment);
      prismaMock.segment.update.mockResolvedValue(mockSegment);
      ingestionClientMock.evaluateFilter.mockResolvedValue({
        userIds: ['user-alice'],
        totalMatched: 1,
      });

      const result = await service.getSegmentMembers(mockTenantId, mockSegmentId, { page: 1, limit: 10 });

      expect(ingestionClientMock.evaluateFilter).toHaveBeenCalledWith(mockSegment.filterDefinition, 1, 10);
      expect(prismaMock.segment.update).toHaveBeenCalledWith({
        where: { id: mockSegmentId },
        data: { lastEvaluatedAt: expect.any(Date) },
      });
      expect(result).toEqual(['user-alice']);
    });

    it('should throw ServiceUnavailableException and NOT update lastEvaluatedAt if downstream evaluation fails', async () => {
      const mockSegment = {
        id: mockSegmentId,
        filterDefinition: { type: 'attribute', field: 'name', operator: 'equals', value: 'Alice' },
      };

      prismaMock.segment.findFirst.mockResolvedValue(mockSegment);
      ingestionClientMock.evaluateFilter.mockRejectedValue(new Error('Connection Refused / 404'));

      await expect(
        service.getSegmentMembers(mockTenantId, mockSegmentId, {})
      ).rejects.toThrow(ServiceUnavailableException);

      expect(prismaMock.segment.update).not.toHaveBeenCalled();
    });
  });
});
