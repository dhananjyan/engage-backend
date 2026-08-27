import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TemplateService } from './template.service';
import { PrismaService } from './prisma.service';
import { CommonLogger } from '@engage-backend/common';

describe('TemplateService Integration Tests', () => {
  let service: TemplateService;
  let prisma: PrismaService;

  const mockTenantId = '11111111-1111-1111-1111-111111111111';
  const loggerMock = {
    customLog: jest.fn(),
    log: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  };

  beforeAll(async () => {
    // Set environment configuration for tests
    process.env.ALLOWED_CHANNELS = 'email,push,sms,whatsapp,in_app';

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        TemplateService,
        PrismaService,
        {
          provide: CommonLogger,
          useValue: loggerMock,
        },
      ],
    }).compile();

    service = moduleRef.get<TemplateService>(TemplateService);
    prisma = moduleRef.get<PrismaService>(PrismaService);
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.templateVersion.deleteMany({
      where: { tenantId: mockTenantId },
    });
    await prisma.template.deleteMany({
      where: { tenantId: mockTenantId },
    });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.templateVersion.deleteMany({
      where: { tenantId: mockTenantId },
    });
    await prisma.template.deleteMany({
      where: { tenantId: mockTenantId },
    });
  });

  describe('Validation - Channel Allow-list & Per-channel Body Schemas', () => {
    it('should reject template creation if the channel is not in ALLOWED_CHANNELS', async () => {
      const dto = {
        name: 'Invalid Channel Template',
        channel: 'unsupported_channel',
        subject: 'Welcome!',
        body: { text: 'Hello' },
      };

      await expect(service.createTemplate(mockTenantId, dto)).rejects.toThrow(BadRequestException);
    });

    it('should validate and reject email body missing HTML or variables array', async () => {
      const dto = {
        name: 'Invalid Email',
        channel: 'email',
        subject: 'Welcome',
        body: { text: 'Hello' } as any, // Missing html and variables
      };

      await expect(service.createTemplate(mockTenantId, dto)).rejects.toThrow(BadRequestException);
    });

    it('should validate and reject push body missing title or body', async () => {
      const dto = {
        name: 'Invalid Push',
        channel: 'push',
        body: { data: { click_action: 'OPEN' } } as any, // Missing title and body
      };

      await expect(service.createTemplate(mockTenantId, dto)).rejects.toThrow(BadRequestException);
    });

    it('should validate and reject push body containing subject', async () => {
      const dto = {
        name: 'Push With Subject',
        channel: 'push',
        subject: 'Should not have subject',
        body: { title: 'Alert', body: 'New messages' },
      };

      await expect(service.createTemplate(mockTenantId, dto)).rejects.toThrow(BadRequestException);
    });

    it('should validate and enforce non-empty body for other channels (sms/whatsapp)', async () => {
      const dto = {
        name: 'Empty SMS Body',
        channel: 'sms',
        body: {}, // Empty JSON object
      };

      await expect(service.createTemplate(mockTenantId, dto)).rejects.toThrow(BadRequestException);
    });
  });

  describe('Workflow - Draft / Publish Lifecycle', () => {
    it('should create template draft row with status draft, versionNumber null, and currentVersionId null', async () => {
      const dto = {
        name: 'Welcome Template',
        channel: 'email',
        subject: 'Welcome to Antigravity!',
        body: { html: '<p>Welcome {{user.name}}</p>', variables: ['user.name'] },
      };

      const template = await service.createTemplate(mockTenantId, dto);
      expect(template.name).toBe(dto.name);
      expect(template.channel).toBe(dto.channel);
      expect(template.currentVersionId).toBeNull();

      const versions = await prisma.templateVersion.findMany({
        where: { templateId: template.id, tenantId: mockTenantId },
      });
      expect(versions).toHaveLength(1);
      expect(versions[0].status).toBe('draft');
      expect(versions[0].versionNumber).toBeNull();
      expect(versions[0].subject).toBe(dto.subject);
    });

    it('should mutate active draft row in-place upon subsequent updates', async () => {
      const dto = {
        name: 'Welcome Template',
        channel: 'email',
        subject: 'Welcome 1',
        body: { html: 'Hello {{user.name}}', variables: ['user.name'] },
      };

      const template = await service.createTemplate(mockTenantId, dto);

      const updateDto = {
        name: 'Welcome Template',
        channel: 'email',
        subject: 'Welcome 2',
        body: { html: 'Hi {{user.name}}', variables: ['user.name'] },
      };

      await service.updateTemplate(mockTenantId, template.id, updateDto);

      // Confirm only 1 draft version exists
      const versions = await prisma.templateVersion.findMany({
        where: { templateId: template.id, tenantId: mockTenantId },
      });
      expect(versions).toHaveLength(1);
      expect(versions[0].status).toBe('draft');
      expect(versions[0].subject).toBe(updateDto.subject);
      expect(versions[0].body).toEqual(updateDto.body);
    });

    it('should fail updates that attempt to modify the template channel', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'Email Template',
        channel: 'email',
        subject: 'Subject',
        body: { html: 'Hi', variables: [] },
      });

      await expect(
        service.updateTemplate(mockTenantId, template.id, {
          name: 'Email Template',
          channel: 'push', // Trying to change to push
          body: { title: 'Title', body: 'Body' },
        })
      ).rejects.toThrow(BadRequestException);
    });

    it('should submit draft, assign version number, change status to published, and map currentVersionId', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'Email Template',
        channel: 'email',
        subject: 'Subject',
        body: { html: 'Hi', variables: [] },
      });

      const publishedTemplate = await service.submitTemplate(mockTenantId, template.id);
      expect(publishedTemplate.currentVersionId).not.toBeNull();

      const versions = await prisma.templateVersion.findMany({
        where: { templateId: template.id, tenantId: mockTenantId },
      });
      expect(versions).toHaveLength(1);
      expect(versions[0].status).toBe('published');
      expect(versions[0].versionNumber).toBe(1);
      expect(publishedTemplate.currentVersionId).toBe(versions[0].id);
    });

    it('should seed a new draft from published version content upon PUT, leaving published immutable', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'Email Template',
        channel: 'email',
        subject: 'Subject V1',
        body: { html: 'Hi V1', variables: [] },
      });

      await service.submitTemplate(mockTenantId, template.id);

      const updateDto = {
        name: 'Email Template',
        channel: 'email',
        subject: 'Subject V2',
        body: { html: 'Hi V2', variables: [] },
      };

      await service.updateTemplate(mockTenantId, template.id, updateDto);

      // Verify draft and published rows coexist
      const versions = await prisma.templateVersion.findMany({
        where: { templateId: template.id, tenantId: mockTenantId },
        orderBy: { createdAt: 'asc' },
      });
      expect(versions).toHaveLength(2);
      expect(versions[0].status).toBe('published');
      expect(versions[0].versionNumber).toBe(1);
      expect(versions[0].subject).toBe('Subject V1');

      expect(versions[1].status).toBe('draft');
      expect(versions[1].versionNumber).toBeNull();
      expect(versions[1].subject).toBe('Subject V2');
    });

    it('should return published versions under getVersions and drafts under getDraft', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'SMS Template',
        channel: 'sms',
        body: { text: 'Text V1' },
      });

      // Assert draft query returns active draft
      const draft = await service.getDraft(mockTenantId, template.id);
      expect(draft.status).toBe('draft');

      // Assert versions query returns empty (since not published yet)
      const versionsEmpty = await service.getVersions(mockTenantId, template.id);
      expect(versionsEmpty).toHaveLength(0);

      // Publish draft
      await service.submitTemplate(mockTenantId, template.id);

      // Assert versions query returns published version
      const versions = await service.getVersions(mockTenantId, template.id);
      expect(versions).toHaveLength(1);
      expect(versions[0].versionNumber).toBe(1);

      // Assert draft query throws 404 since it has been published
      await expect(service.getDraft(mockTenantId, template.id)).rejects.toThrow(NotFoundException);
    });
  });

  describe('Submit Concurrency & Locking', () => {
    it('should serialize concurrent submit requests, only allowing one to publish a given draft', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'SMS Lock Test',
        channel: 'sms',
        body: { text: 'Text' },
      });

      // Invoke concurrent submit operations
      const promises = [
        service.submitTemplate(mockTenantId, template.id),
        service.submitTemplate(mockTenantId, template.id),
      ];

      const results = await Promise.allSettled(promises);

      const fulfilled = results.filter(r => r.status === 'fulfilled');
      const rejected = results.filter(r => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      // The second request must fail because the active draft was already published by the first
      const failReason = (rejected[0] as PromiseRejectedResult).reason;
      expect(failReason).toBeInstanceOf(BadRequestException);
      expect(failReason.message).toContain('No active draft exists');
    });
  });

  describe('Personalization Variables & Substitution Render Engine', () => {
    it('should substitute nested variables in body and subject', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'Personalization Test',
        channel: 'email',
        subject: 'Hey {{user.name}}!',
        body: {
          html: '<div>Welcome back {{user.name}} to your {{company.tier}} tier!</div>',
          variables: ['user.name', 'company.tier'],
        },
      });

      const draft = await service.getDraft(mockTenantId, template.id);

      const context = {
        user: { name: 'Bob' },
        company: { tier: 'Premium' },
      };

      const result = await service.renderVersion(mockTenantId, draft.id, { context });
      expect(result.subject).toBe('Hey Bob!');
      expect(result.body).toEqual({
        html: '<div>Welcome back Bob to your Premium tier!</div>',
        variables: ['user.name', 'company.tier'],
      });
    });

    it('should substitute string variables inside nested push data payload, preserving non-string keys', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'Push Test',
        channel: 'push',
        body: {
          title: 'Hi {{name}}',
          body: 'New notification',
          data: {
            alertId: 101, // non-string value
            deep_link: 'myapp://users/{{id}}',
          },
        },
      });

      const draft = await service.getDraft(mockTenantId, template.id);

      const context = {
        name: 'Charlie',
        id: 'user-uuid-999',
      };

      const result = await service.renderVersion(mockTenantId, draft.id, { context });
      expect(result.body).toEqual({
        title: 'Hi Charlie',
        body: 'New notification',
        data: {
          alertId: 101,
          deep_link: 'myapp://users/user-uuid-999',
        },
      });
    });

    it('should fail with 400 listing missing variables if context lacks any dot-path values', async () => {
      const template = await service.createTemplate(mockTenantId, {
        name: 'Missing Variables Test',
        channel: 'email',
        subject: 'Hey {{user.name}} from {{user.company.name}}!',
        body: {
          html: 'Hi',
          variables: [],
        },
      });

      const draft = await service.getDraft(mockTenantId, template.id);

      // Pass context missing both 'user.name' and 'user.company.name'
      const context = {
        user: { age: 30 },
      };

      await expect(
        service.renderVersion(mockTenantId, draft.id, { context })
      ).rejects.toThrow(BadRequestException);

      try {
        await service.renderVersion(mockTenantId, draft.id, { context });
      } catch (err: any) {
        expect(err.message).toContain('user.name');
        expect(err.message).toContain('user.company.name');
      }
    });
  });
});
