import * as Joi from 'joi';

export const baseConfigSchema = {
  PORT: Joi.number().default(3000),
  SERVICE_NAME: Joi.string().required(),
  INTERNAL_API_KEY: Joi.string().required(),
  DATABASE_URL: Joi.string().optional(),
  REDIS_URL: Joi.string().optional(),
};

export const gatewayConfigSchema = Joi.object({
  ...baseConfigSchema,
  JWT_SECRET: Joi.string().required(),
  JWT_EXPIRY: Joi.string().default('1d'),
  REDIS_URL: Joi.string().required(),
  DATABASE_URL: Joi.string().required(),
  JWT_ACCESS_SECRET: Joi.string().required(),
  JWT_ACCESS_EXPIRY: Joi.string().default('15m'),
  JWT_REFRESH_SECRET: Joi.string().required(),
  JWT_REFRESH_EXPIRY: Joi.string().default('7d'),
  PASSWORD_HASH_ROUNDS: Joi.number().default(12),
  THROTTLE_INGEST_TTL: Joi.number().default(1),
  THROTTLE_INGEST_LIMIT: Joi.number().default(600),
  THROTTLE_ADMIN_TTL: Joi.number().default(60),
  THROTTLE_ADMIN_LIMIT: Joi.number().default(100),
  THROTTLE_AUTH_TTL: Joi.number().default(60),
  THROTTLE_AUTH_LIMIT: Joi.number().default(5),
  API_KEY_CACHE_TTL_SECONDS: Joi.number().default(300),
  INGESTION_SERVICE_URL: Joi.string().required(),
  PROFILE_SERVICE_URL: Joi.string().required(),
  SEGMENTATION_SERVICE_URL: Joi.string().required(),
  TEMPLATE_SERVICE_URL: Joi.string().required(),
  CAMPAIGN_SERVICE_URL: Joi.string().required(),
  EMAIL_CHANNEL_SERVICE_URL: Joi.string().required(),
  PUSH_CHANNEL_SERVICE_URL: Joi.string().required(),
  REPORTING_SERVICE_URL: Joi.string().required(),
});

export const ingestionConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().required(),
  MAX_EVENT_PAYLOAD_BYTES: Joi.number().default(51200),
  MAX_ATTRIBUTES_PAYLOAD_BYTES: Joi.number().default(51200),
  MAX_CSV_IMPORT_SIZE_BYTES: Joi.number().default(10485760),
  SYSTEM_EVENT_NAMES: Joi.string().required().custom((value, helpers) => {
    try {
      const parsed = JSON.parse(value);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return helpers.error('any.custom');
      }
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v !== 'string') {
          return helpers.error('any.custom');
        }
      }
      return value;
    } catch (e) {
      return helpers.error('any.custom');
    }
  }),
});

export const profileConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().required(),
  INGESTION_SERVICE_URL: Joi.string().required(),
  INGESTION_SERVICE_TIMEOUT_MS: Joi.number().default(5000),
  DEFAULT_CONSENT_CHANNELS: Joi.string().default('email,push'),
  DEFAULT_CONSENT_STATUS: Joi.string().valid('opted_in', 'opted_out', 'bounced').default('opted_in'),
});

export const segmentationConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  INGESTION_SERVICE_URL: Joi.string().required(),
});

export const templateConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  ALLOWED_CHANNELS: Joi.string().default('email,push,sms,whatsapp,in_app'),
});

export const campaignConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().required(),
  SEGMENTATION_SERVICE_URL: Joi.string().required(),
  TEMPLATE_SERVICE_URL: Joi.string().required(),
  INGESTION_SERVICE_URL: Joi.string().required(),
  PUSH_QUEUE_NAME: Joi.string().default('push-channel-queue'),
  EMAIL_QUEUE_NAME: Joi.string().default('email-channel-queue'),
  SEND_JOB_BATCH_SIZE: Joi.number().default(100),
});

export const emailChannelConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().required(),
  SENDGRID_API_KEY: Joi.string().default('mock-sendgrid-key'),
  SES_ACCESS_KEY: Joi.string().default('mock-ses-key'),
});

export const pushChannelConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().required(),
  FCM_CREDENTIALS_JSON: Joi.string().default('mock-fcm-credentials'),
});

export const reportingConfigSchema = Joi.object({
  ...baseConfigSchema,
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().required(),
  EMAIL_CHANNEL_SERVICE_URL: Joi.string().required(),
  PUSH_CHANNEL_SERVICE_URL: Joi.string().required(),
});

export function validateConfig(schema: Joi.ObjectSchema, config: Record<string, any>) {
  const { error, value } = schema.validate(config, {
    allowUnknown: true,
    abortEarly: false,
  });
  if (error) {
    throw new Error(`Config validation error: ${error.message}`);
  }
  return value;
}
