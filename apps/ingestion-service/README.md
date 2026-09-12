# Ingestion Service System Events Registry

This service maintains a platform-wide configuration of canonical "lifecycle" event names mapping standard concept keys to physical database names.

---

## 1. System Event Names Mapping

*   **Registry Config**: Validated on boot via `SYSTEM_EVENT_NAMES` env config.
*   **Canonical Concepts**:
    *   `profile_created`: Fired when a new user profile is registered.
    *   `login`: Fired when a user authenticates.
    *   `logout`: Fired when a session ends.
    *   `consent_updated`: Fired when channel consent changes.

---

## 2. Emission Source and Scope

*   **Tenant-Emitted Events**: `profile_created`, `login`, and `logout` describe the tenant's own end customers. They are reported through the existing public events route `POST /engage/ingestion/v1/events` by the tenant's SDK.
*   **System-Emitted Consent Events (`consent_updated`)**: This event has no active emitter yet. It depends on a future update in `profile-service` to call `ingestion-service`'s standard event ingestion path whenever a user's consent is modified.
