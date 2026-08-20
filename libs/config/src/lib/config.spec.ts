import { validateConfig, gatewayConfigSchema } from './config';

describe('Config Validation Library', () => {
  it('should validate a valid gateway configuration', () => {
    const validConfig = {
      PORT: '3000',
      SERVICE_NAME: 'gateway-service',
      JWT_SECRET: 'secret',
      INTERNAL_API_KEY: 'api-key',
      REDIS_URL: 'redis://localhost:6379',
      API_KEY_MAPPING: 'key:val',
      JWT_ACCESS_SECRET: 'access-secret',
      JWT_REFRESH_SECRET: 'refresh-secret',
      DATABASE_URL: 'postgresql://localhost:5432/engage',
      INGESTION_SERVICE_URL: 'http://localhost:3001',
      PROFILE_SERVICE_URL: 'http://localhost:3002',
      SEGMENTATION_SERVICE_URL: 'http://localhost:3003',
      TEMPLATE_SERVICE_URL: 'http://localhost:3004',
      CAMPAIGN_SERVICE_URL: 'http://localhost:3005',
      EMAIL_CHANNEL_SERVICE_URL: 'http://localhost:3006',
      PUSH_CHANNEL_SERVICE_URL: 'http://localhost:3007',
      REPORTING_SERVICE_URL: 'http://localhost:3008',
    };
    const res = validateConfig(gatewayConfigSchema, validConfig);
    expect(res).toBeDefined();
    expect(res.PORT).toBe(3000);
  });

  it('should throw a validation error for incomplete configuration', () => {
    const invalidConfig = {
      PORT: '3000',
    };
    expect(() => validateConfig(gatewayConfigSchema, invalidConfig)).toThrow();
  });
});
