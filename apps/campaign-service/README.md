# Campaign Service MVP Orchestrator

This document details the configuration, architecture decisions, and operational gaps for `campaign-service` inside the monorepo.

---

## 1. Architectural Gaps & Non-existent Endpoints

### §2.1 Personalization + Consent Bulk Fetch Gap
*   **Gap**: Personalization context (attributes) and consent status (`__consent.<channel>`) are read from `ingestion-service`'s mirror database using a bulk fetch route:
    `POST /engage/ingestion/v1/attributes/bulk-fetch`
    This endpoint does not exist yet. Real sends will fail at this step with a `503 Service Unavailable` error until this endpoint is implemented.
*   **Safeguard 1 (Reserved Key Namespace)**: The public write path (`POST /attributes` on ingestion-service) must reject incoming writes matching the `__consent.*` format to prevent SDK users from self-auditing or writing consent state.
*   **Safeguard 2 (Staleness NFR)**: A sync staleness window exists because consent is mirrored. Explicit product sign-off is needed for maximum acceptable staleness.

### §2.2 Audience Resolution Dependency Gap
*   **Gap**: `campaign-service` resolves segment members by calling `segmentation-service`'s `GET /segments/:id/members` which in turn depends on the unbuilt ingestion `/segments/evaluate` endpoint. Real sends will currently fail with a `503 Service Unavailable` error at this step.

---

## 2. Resolved Ambiguities

### §2.3 `template_version_id` Resolution Timing
*   **Timing Rule**: The template version is pinned immediately at campaign creation (`POST /campaigns`). If the template has no published versions (i.e. `currentVersionId` is null), the API rejects the request with a `400 BadRequestException`. A subsequent publication of the template does not alter the version assigned to the campaign definition.

### §2.4 Test-Send Semantics
*   **Behavior**: A test-send (`POST /campaigns/:id/test-send`) runs through the identical delivery pipelines (including consent checks and manual suppressions). If the recipient is excluded by suppression or consent, the API returns a `409 ConflictException` (instead of silently skipping or silently sending).

### §2.5 Scheduling Mechanism & Reschedule Cancellation
*   **Engine**: BullMQ delayed jobs (`delay = runAt - now()`) are queued to `'campaign-scheduler-queue'`.
*   **Reschedule**: When rescheduling, any pending schedule (`executed: false`) is cancelled by querying its `bullmqJobId` and removing the delayed job from Redis before creating the new schedule record.
*   **Idempotency**: The worker processor executes inside a database transaction, checking `schedule.executed === false` and marking it true before running.

### §2.6 Send-Job Batching Math
*   **Math**: Large recipient lists are chunked using `SEND_JOB_BATCH_SIZE` (default: 100). One BullMQ job is enqueued per chunk to optimize memory/storage performance.

### §2.7 Suppression vs. Consent Precedence
*   **Precedence**: Local manual suppressions (global or channel-specific) always override consent, blocking sends even if consent is marked `'opted_in'`.

### §2.8 `campaigns.status = 'failed'` Scope
*   **Definition**: Status is set to `'failed'` if the orchestration itself fails (template rendering errors, lack of members, or downstream service outages). Individual receipt failures do not mark the campaign status as failed.

### §2.9 Auditability & `x-account-id` Gap
*   **NFR Gap**: Individual administrator IDs (`x-account-id`) are not yet propagated by the HTTP client wrapper inside `libs/common`. Log statements fallback to recording `tenantId` and documenting that the acting-account identifier is unavailable.
