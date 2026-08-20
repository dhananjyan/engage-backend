# Customer Engagement Platform (CEP) - Phase 1 MVP Backend

This monorepo contains the Phase 1 MVP backend microservices for the multi-tenant SaaS Customer Engagement Platform, implemented as a **NestJS monorepo using Nx**.

## Monorepo Architecture

The monorepo contains the following components:

```
├── apps/
│   ├── gateway-service/          # Single public gateway entry (Auth, Rate Limiting, Proxy)
│   ├── ingestion-service/        # Handles events, custom attributes, and async CSV import
│   ├── profile-service/          # Tracks profiles and per-channel opt-in/opt-out consent
│   ├── segmentation-service/     # Resolves dynamic segment rules against profiles on-demand
│   ├── template-service/         # Stores personalization templates (pinned by version)
│   ├── campaign-service/         # Campaigns orchestration scheduler (filters consent & suppression)
│   ├── email-channel-service/    # Async BullMQ worker sending emails (SendGrid / SES fallback)
│   ├── push-channel-service/     # Async BullMQ worker sending push notifications (FCM / APNs fallback)
│   └── reporting-service/        # Rolls up metrics, exports delivery logs, handles webhooks
├── libs/
│   ├── common/                   # Context store (ALS), logging, HTTP client,guards & exception filter
│   ├── dto/                      # Shared request/response DTOs with validation
│   └── config/                   # Joi env validation schemas per service
```

### Core Mechanisms Built-in:
1. **Uniform Request Context (URC)**: Every service checks for and propagates `x-request-id` and `x-timestamp` headers. Rejections (`400 Bad Request`) happen immediately at the edge.
2. **Inter-Service Security**: Services run isolated in the private Docker network and validate a static shared secret (`x-internal-api-key`) in addition to network boundaries.
3. **API Key Security**: Ingestion SDK keys are stored hashed (SHA-256) inside Gateway registries and are never logged or stored in cleartext.
4. **Log Sanitization**: PII (emails, phone) and secrets (`x-api-key`, `jwt`) are automatically masked or redacted in log parameters.
5. **Webhook Deduplication**: Reporting webhook endpoints record `provider_message_id` + `event_type` in a unique constraint table (`ProcessedWebhook`) before rolling up campaign statistics to prevent double-counting.

---

## Local Development Prerequisites

- Node.js `v20.x` or `v22.x` (Prisma v5 is compatible with `v22.3.0`)
- Docker & Docker Compose
- npm

---

## Getting Started

### 1. Configure the Environment
Copy the example environment template to `.env` at the monorepo root:
```bash
cp .env.example .env
```
Ensure all variables are populated correctly.

### 2. Start PostgreSQL & Redis Services
Spin up Postgres and Redis using Docker Compose:
```bash
docker-compose up -d postgres redis
```

### 3. Generate Databases & Prisma Clients
Run migrations for each service using the provided Prisma schema definitions. For local development, you can push the schemas directly to Postgres schemas:
```bash
# Push schemas to create tables in separate namespaces inside the "engage" DB
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=ingestion" npx prisma db push --schema=apps/ingestion-service/prisma/schema.prisma
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=profile" npx prisma db push --schema=apps/profile-service/prisma/schema.prisma
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=segmentation" npx prisma db push --schema=apps/segmentation-service/prisma/schema.prisma
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=template" npx prisma db push --schema=apps/template-service/prisma/schema.prisma
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=campaign" npx prisma db push --schema=apps/campaign-service/prisma/schema.prisma
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=email_channel" npx prisma db push --schema=apps/email-channel-service/prisma/schema.prisma
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=push_channel" npx prisma db push --schema=apps/push-channel-service/prisma/schema.prisma
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/engage?schema=reporting" npx prisma db push --schema=apps/reporting-service/prisma/schema.prisma
```

Compile the client engines for each schema:
```bash
./generate_prisma.sh
```

### 4. Running the Microservices Locally
To start a service locally using Nx:
```bash
# Gateway Service
npx nx serve gateway-service

# Ingestion Service
npx nx serve ingestion-service

# Profile Service
npx nx serve profile-service

# Segmentation Service
npx nx serve segmentation-service

# Template Service
npx nx serve template-service

# Campaign Service
npx nx serve campaign-service

# Channel Services (BullMQ Workers)
npx nx serve email-channel-service
npx nx serve push-channel-service

# Reporting Service
npx nx serve reporting-service
```

---

## Swagger Documentation (API Docs)
When the services are running, you can explore their interactive REST APIs directly via their local Swagger paths:
- API Gateway docs: [http://localhost:3000/engage/gateway/v1/docs](http://localhost:3000/engage/gateway/v1/docs)
- Ingestion Service: [http://localhost:3001/engage/ingestion/v1/docs](http://localhost:3001/engage/ingestion/v1/docs)
- Profile Service: [http://localhost:3002/engage/profile/v1/docs](http://localhost:3002/engage/profile/v1/docs)
- Segmentation Service: [http://localhost:3003/engage/segmentation/v1/docs](http://localhost:3003/engage/segmentation/v1/docs)
- Template Service: [http://localhost:3004/engage/template/v1/docs](http://localhost:3004/engage/template/v1/docs)
- Campaign Service: [http://localhost:3005/engage/campaign/v1/docs](http://localhost:3005/engage/campaign/v1/docs)
- Email Channel Service: [http://localhost:3006/engage/email-channel/v1/docs](http://localhost:3006/engage/email-channel/v1/docs)
- Push Channel Service: [http://localhost:3007/engage/push-channel/v1/docs](http://localhost:3007/engage/push-channel/v1/docs)
- Reporting Service: [http://localhost:3008/engage/reporting/v1/docs](http://localhost:3008/engage/reporting/v1/docs)

---

## Verifying Integration Paths (Testing Flow)

Every request must include the URC headers `x-request-id` (UUID format) and `x-timestamp` (ISO8601).

### 1. Ingest an Event
Call the public ingestion route via Gateway using the SDK API Key (e.g. `clientkey123` mapped to `c24b24cb-4d43-4e45-8120-ef82e44d3201`):
```bash
curl -X POST http://localhost:3000/engage/ingestion/v1/events \
  -H "Content-Type: application/json" \
  -H "x-request-id: 123e4567-e89b-12d3-a456-426614174000" \
  -H "x-timestamp: 2026-08-18T00:00:00Z" \
  -H "x-api-key: clientkey123" \
  -d '{
    "eventName": "purchase_completed",
    "userId": "d3b07384-d113-4956-a51b-252f854619d0",
    "source": "sdk_web",
    "occurredAt": "2026-08-18T00:00:00Z",
    "properties": { "amount": 150.00 }
  }'
```

### 2. Update Attributes
```bash
curl -X POST http://localhost:3000/engage/ingestion/v1/attributes \
  -H "Content-Type: application/json" \
  -H "x-request-id: 123e4567-e89b-12d3-a456-426614174001" \
  -H "x-timestamp: 2026-08-18T00:00:00Z" \
  -H "x-api-key: clientkey123" \
  -d '{
    "userId": "d3b07384-d113-4956-a51b-252f854619d0",
    "attributes": { "plan": "premium", "country": "US" }
  }'
```

### 3. Verify Health Check
Every service exposes a `/health` endpoint:
```bash
curl http://localhost:3000/health
```

---

## Running Unit Tests
To run unit tests across all libraries and applications in the workspace:
```bash
npx nx run-many --target=test --all
```
