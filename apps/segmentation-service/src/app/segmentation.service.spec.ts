import { evaluateRuleTree, validateFilterDefinition, SegmentationService } from './segmentation.service';
import { BadRequestException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from './prisma.service';
import { HttpClientService, CommonLogger } from '@engage-backend/common';
import { of, throwError } from 'rxjs';

describe('Segmentation Service Tests', () => {
  const profile = {
    id: 'user-1',
    email: 'test@example.com',
    name: 'Alice',
    attributes: {
      plan: 'premium',
      country: 'US',
      age: 25,
    },
  };

  describe('Segmentation Rule Evaluator', () => {
    it('should evaluate simple EQUALS operator correctly', () => {
      const node = { field: 'attributes.plan', operator: 'equals', value: 'premium' };
      expect(evaluateRuleTree(profile, node)).toBe(true);

      const failNode = { field: 'attributes.plan', operator: 'equals', value: 'free' };
      expect(evaluateRuleTree(profile, failNode)).toBe(false);
    });

    it('should evaluate nested logical AND conditions', () => {
      const tree = {
        condition: 'AND',
        rules: [
          { field: 'attributes.plan', operator: 'equals', value: 'premium' },
          { field: 'attributes.country', operator: 'equals', value: 'US' },
        ],
      };
      expect(evaluateRuleTree(profile, tree)).toBe(true);

      const failTree = {
        condition: 'AND',
        rules: [
          { field: 'attributes.plan', operator: 'equals', value: 'premium' },
          { field: 'attributes.country', operator: 'equals', value: 'CA' },
        ],
      };
      expect(evaluateRuleTree(profile, failTree)).toBe(false);
    });

    it('should evaluate logical OR conditions', () => {
      const tree = {
        condition: 'OR',
        rules: [
          { field: 'attributes.country', operator: 'equals', value: 'CA' },
          { field: 'attributes.plan', operator: 'equals', value: 'premium' },
        ],
      };
      expect(evaluateRuleTree(profile, tree)).toBe(true);
    });

    it('should evaluate numeric comparisons', () => {
      const gtNode = { field: 'attributes.age', operator: 'greater_than', value: 20 };
      expect(evaluateRuleTree(profile, gtNode)).toBe(true);

      const ltNode = { field: 'attributes.age', operator: 'less_than', value: 20 };
      expect(evaluateRuleTree(profile, ltNode)).toBe(false);
    });

    it('should return false for missing fields regardless of operator', () => {
      const missingFieldNode = { field: 'attributes.nonexistent', operator: 'equals', value: 'any' };
      expect(evaluateRuleTree(profile, missingFieldNode)).toBe(false);

      const missingFieldNotNode = { field: 'attributes.nonexistent', operator: 'not_equals', value: 'any' };
      expect(evaluateRuleTree(profile, missingFieldNotNode)).toBe(false);
    });
  });

  describe('Filter Definition Grammar Validation', () => {
    it('should pass on valid rule definitions', () => {
      const valid = {
        condition: 'AND',
        rules: [
          { field: 'name', operator: 'contains', value: 'alice' },
          { field: 'plan', operator: 'equals', value: 'gold' },
          { field: 'attributes.age', operator: 'greater_than', value: 30 },
        ],
      };
      expect(() => validateFilterDefinition(valid)).not.toThrow();
    });

    it('should reject non-logical/non-leaf nodes', () => {
      expect(() => validateFilterDefinition(null)).toThrow(BadRequestException);
      expect(() => validateFilterDefinition('string')).toThrow(BadRequestException);
    });

    it('should reject invalid logical conditions', () => {
      const invalid = { condition: 'XOR', rules: [] };
      expect(() => validateFilterDefinition(invalid)).toThrow(BadRequestException);
    });

    it('should reject logical nodes with empty or non-array rules', () => {
      expect(() => validateFilterDefinition({ condition: 'AND', rules: {} })).toThrow(BadRequestException);
      expect(() => validateFilterDefinition({ condition: 'AND', rules: [] })).toThrow(BadRequestException);
    });

    it('should reject leaves with missing keys', () => {
      expect(() => validateFilterDefinition({ field: 'name', operator: 'equals' })).toThrow(BadRequestException);
    });

    it('should reject leaves with invalid operators', () => {
      expect(() => validateFilterDefinition({ field: 'name', operator: 'regex', value: 'foo' })).toThrow(BadRequestException);
    });

    it('should reject leaves with invalid type coherence', () => {
      // numeric operator with non-numeric value
      expect(() => validateFilterDefinition({ field: 'age', operator: 'greater_than', value: 'thirty' })).toThrow(BadRequestException);
      // contains operator with non-string value
      expect(() => validateFilterDefinition({ field: 'name', operator: 'contains', value: 123 })).toThrow(BadRequestException);
      // equals operator with non-primitive value
      expect(() => validateFilterDefinition({ field: 'info', operator: 'equals', value: { key: 'val' } })).toThrow(BadRequestException);
    });

    it('should reject nesting depth greater than 5', () => {
      const buildDeepTree = (depth: number): any => {
        if (depth === 0) return { field: 'name', operator: 'equals', value: 'A' };
        return { condition: 'AND', rules: [buildDeepTree(depth - 1)] };
      };
      const validDeep = buildDeepTree(5);
      const invalidDeep = buildDeepTree(6);

      expect(() => validateFilterDefinition(validDeep)).not.toThrow();
      expect(() => validateFilterDefinition(invalidDeep)).toThrow(BadRequestException);
    });

    it('should reject leaf node count greater than 50', () => {
      const rules = Array.from({ length: 51 }, () => ({ field: 'name', operator: 'equals', value: 'A' }));
      const invalidTree = { condition: 'OR', rules };
      expect(() => validateFilterDefinition(invalidTree)).toThrow(BadRequestException);
    });
  });

  describe('SegmentationService Integration Tests', () => {
    let service: SegmentationService;
    let prismaMock: any;
    let httpClientMock: any;
    let loggerMock: any;

    const mockTenantId = '11111111-1111-1111-1111-111111111111';
    const mockUserId = '22222222-2222-2222-2222-222222222222';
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

      httpClientMock = {
        get: jest.fn(),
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
          { provide: HttpClientService, useValue: httpClientMock },
          { provide: CommonLogger, useValue: loggerMock },
        ],
      }).compile();

      service = module.get<SegmentationService>(SegmentationService);
    });

    it('should list segments scoped by tenantId with pagination', async () => {
      prismaMock.segment.findMany.mockResolvedValue([]);
      await service.listSegments(mockTenantId, { page: 2, limit: 30 });

      expect(prismaMock.segment.findMany).toHaveBeenCalledWith({
        where: { tenantId: mockTenantId },
        skip: 30,
        take: 30,
        orderBy: { createdAt: 'desc' },
      });
    });

    it('should throw NotFoundException if getSegment fails to locate segment', async () => {
      prismaMock.segment.findFirst.mockResolvedValue(null);
      await expect(service.getSegment(mockTenantId, mockSegmentId)).rejects.toThrow(NotFoundException);
    });

    it('should page-loop fetch profiles and return filtered matching userIds', async () => {
      const mockSegment = {
        id: mockSegmentId,
        filterDefinition: { field: 'attributes.plan', operator: 'equals', value: 'premium' },
      };

      prismaMock.segment.findFirst.mockResolvedValue(mockSegment);
      prismaMock.segment.update.mockResolvedValue(mockSegment);

      // Return page 1 with exactly 100 items (one matching premium plan)
      const page1Profiles = Array.from({ length: 99 }, (_, i) => ({ id: `usr-free-${i}`, attributes: { plan: 'free' } }));
      page1Profiles.push({ id: 'u1', attributes: { plan: 'premium' } });

      // Return page 2 with one item (matching premium plan)
      const page2Profiles = [{ id: 'u3', attributes: { plan: 'premium' } }];

      httpClientMock.get
        .mockReturnValueOnce(of({ data: page1Profiles }))
        .mockReturnValueOnce(of({ data: page2Profiles }));

      const result = await service.getSegmentMembers(mockTenantId, mockSegmentId, { page: 1, limit: 10 });

      expect(httpClientMock.get).toHaveBeenCalledTimes(2);
      expect(result).toEqual(['u1', 'u3']);
      expect(prismaMock.segment.update).toHaveBeenCalledWith({
        where: { id: mockSegmentId },
        data: { lastEvaluatedAt: expect.any(Date) },
      });
    });

    it('should throw InternalServerErrorException if profile-service fails or times out', async () => {
      prismaMock.segment.findFirst.mockResolvedValue({ id: mockSegmentId, filterDefinition: {} });
      httpClientMock.get.mockReturnValue(throwError(() => new Error('Connection timeout')));

      await expect(
        service.getSegmentMembers(mockTenantId, mockSegmentId, {})
      ).rejects.toThrow(InternalServerErrorException);
    });

    it('should throw InternalServerErrorException if tenant profile count exceeds 10,000 safety threshold', async () => {
      prismaMock.segment.findFirst.mockResolvedValue({ id: mockSegmentId, filterDefinition: {} });

      const massivePage = Array.from({ length: 100 }, (_, i) => ({ id: `usr-${i}` }));
      httpClientMock.get.mockReturnValue(of({ data: massivePage }));

      // Stub looping to simulate more than 10,000 items
      for (let i = 0; i < 101; i++) {
        httpClientMock.get.mockReturnValueOnce(of({ data: massivePage }));
      }

      await expect(
        service.getSegmentMembers(mockTenantId, mockSegmentId, {})
      ).rejects.toThrow(InternalServerErrorException);
    });

    it('should hit in-memory cache and return cached member set on back-to-back calls within 5s', async () => {
      const mockSegment = {
        id: mockSegmentId,
        filterDefinition: { field: 'name', operator: 'equals', value: 'Alice' },
      };
      prismaMock.segment.findFirst.mockResolvedValue(mockSegment);
      prismaMock.segment.update.mockResolvedValue(mockSegment);

      httpClientMock.get.mockReturnValue(of({ data: [{ id: 'alice-id', name: 'Alice' }] }));

      const call1 = await service.getSegmentMembers(mockTenantId, mockSegmentId, { page: 1, limit: 10 });
      const call2 = await service.getSegmentMembers(mockTenantId, mockSegmentId, { page: 1, limit: 10 });

      expect(httpClientMock.get).toHaveBeenCalledTimes(1); // Second call resolved from cache!
      expect(call1).toEqual(['alice-id']);
      expect(call2).toEqual(['alice-id']);
    });
  });
});
