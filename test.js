const axios = require('axios');

// API Configuration
const BASE_URL = 'http://localhost:3000/engage/ingestion/v1';

const COMMON_HEADERS = {
    'Content-Type': 'application/json',
    'x-api-key': 'clientkeyabc',
    'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0ZW5hbnRJZCI6IjBlMWM4NTZjLTFmOTMtNDhkMy1hNDA1LTZiM2ZjNThlZDcyYSIsImFjY291bnRJZCI6ImU1ZDZiM2ZiLTAzYTEtNDRlMi1iOGZkLTRiYTA1ODZmMWFhOCIsInJvbGUiOiJhZG1pbiIsImlhdCI6MTc4NzM5NzExMSwiZXhwIjoxNzg3Mzk4MDExfQ.5DkOyh_39ivmCw4_hWo9FAbhL5lMWx3zn1fQHnTSAqI',
    'Cookie': 'lang=en-US'
};

const getDynamicHeaders = () => {
    const currentTimestamp = Math.floor(Date.now() / 1000).toString();
    return {
        ...COMMON_HEADERS,
        'x-request-id': currentTimestamp,
        'x-timestamp': currentTimestamp
    };
};

// 10 Valid User Attributes Profiles with Valid UUID v4s
const userAttributes = [
    {
        "userId": "299b4787-2dc4-4be7-862b-c7320bc55777",
        "attributes": { "name": "John Doe", "plan": "premium", "age": 32, "email": "john.doe@example.com", "country": "US", "signupDate": "2026-01-15T08:30:00Z", "isSubscriber": true, "lifetimeValue": 450.00 }
    },
    {
        "userId": "a8f3e211-1c90-4d32-98ab-b12480112a90",
        "attributes": { "name": "Sarah Chen", "plan": "free", "age": 27, "email": "sarah.c@example.com", "country": "CA", "signupDate": "2026-06-01T11:20:00Z", "isSubscriber": false, "lifetimeValue": 0.00 }
    },
    {
        "userId": "c4d12980-87ef-4b2a-a92e-3c5820980bb2",
        "attributes": { "name": "Marcus Vance", "plan": "enterprise", "age": 45, "email": "m.vance@techcorp.io", "country": "UK", "signupDate": "2025-11-10T14:00:00Z", "isSubscriber": true, "lifetimeValue": 2400.00 }
    },
    {
        "userId": "e9871234-bc23-411a-8812-70b12a9c3d44",
        "attributes": { "name": "Elena Rostova", "plan": "premium", "age": 29, "email": "elena.r@example.org", "country": "DE", "signupDate": "2026-03-22T09:15:00Z", "isSubscriber": true, "lifetimeValue": 180.00 }
    },
    {
        "userId": "f110c78a-5e43-4f92-b21a-6412e8910021",
        "attributes": { "name": "Alex Rivera", "plan": "free", "age": 38, "email": "arivera@example.com", "country": "US", "signupDate": "2026-07-04T18:45:00Z", "isSubscriber": false, "lifetimeValue": 0.00 }
    },
    {
        "userId": "b5510822-901a-42cd-bf12-111122223333",
        "attributes": { "name": "David Kim", "plan": "free", "age": 24, "email": "dkim@example.kr", "country": "KR", "signupDate": "2026-08-01T10:00:00Z", "isSubscriber": false, "lifetimeValue": 0.00 }
    },
    {
        "userId": "d7719944-8111-4122-aa33-444455556666",
        "attributes": { "name": "Siddharth Patel", "plan": "premium", "age": 34, "email": "spatel@example.in", "country": "IN", "signupDate": "2026-02-14T12:00:00Z", "isSubscriber": true, "lifetimeValue": 520.00 }
    },
    {
        "userId": "33334444-5555-4666-8777-888899990000",
        "attributes": { "name": "Chloe Dubois", "plan": "free", "age": 31, "email": "chloe.d@example.fr", "country": "FR", "signupDate": "2026-05-19T15:30:00Z", "isSubscriber": false, "lifetimeValue": 0.00 }
    },
    {
        "userId": "77778888-9999-4000-8111-222233334444",
        "attributes": { "name": "Liam O'Connor", "plan": "free", "age": 41, "email": "liam.oc@example.ie", "country": "IE", "signupDate": "2025-09-01T08:00:00Z", "isSubscriber": false, "lifetimeValue": 0.00 }
    },
    {
        "userId": "99990000-1111-4222-8333-444455556666",
        "attributes": { "name": "Hannah Schmidt", "plan": "free", "age": 50, "email": "h.schmidt@example.de", "country": "DE", "signupDate": "2026-01-10T11:00:00Z", "isSubscriber": false, "lifetimeValue": 0.00 }
    }
];

// 20 Valid Events using correct sources (sdk_web, sdk_mobile, api, csv_import)
const userEvents = [
    { "eventName": "product_clicked", "userId": "299b4787-2dc4-4be7-862b-c7320bc55777", "properties": { "category": "electronics", "product": "Fan", "price": 299.99 }, "source": "sdk_web", "occurredAt": "2026-08-18T14:29:34Z" },
    { "eventName": "cart_added", "userId": "299b4787-2dc4-4be7-862b-c7320bc55777", "properties": { "category": "electronics", "product": "Fan", "price": 299.99, "quantity": 1 }, "source": "sdk_web", "occurredAt": "2026-08-18T14:31:02Z" },
    { "eventName": "checkout_completed", "userId": "299b4787-2dc4-4be7-862b-c7320bc55777", "properties": { "orderId": "ord_99812", "totalAmount": 299.99, "paymentMethod": "credit_card" }, "source": "sdk_web", "occurredAt": "2026-08-18T14:35:10Z" },
    { "eventName": "product_viewed", "userId": "a8f3e211-1c90-4d32-98ab-b12480112a90", "properties": { "category": "clothing", "product": "Denim Jacket", "price": 89.50 }, "source": "sdk_mobile", "occurredAt": "2026-08-20T09:12:00Z" },
    { "eventName": "cart_added", "userId": "a8f3e211-1c90-4d32-98ab-b12480112a90", "properties": { "category": "clothing", "product": "Denim Jacket", "price": 89.50, "quantity": 1 }, "source": "sdk_mobile", "occurredAt": "2026-08-20T09:14:22Z" },
    { "eventName": "cart_abandoned", "userId": "a8f3e211-1c90-4d32-98ab-b12480112a90", "properties": { "cartValue": 89.50, "itemCount": 1 }, "source": "api", "occurredAt": "2026-08-20T10:14:22Z" },
    { "eventName": "feature_used", "userId": "c4d12980-87ef-4b2a-a92e-3c5820980bb2", "properties": { "featureName": "advanced_export", "format": "csv", "recordCount": 15000 }, "source": "sdk_web", "occurredAt": "2026-08-21T16:05:00Z" },
    { "eventName": "checkout_completed", "userId": "c4d12980-87ef-4b2a-a92e-3c5820980bb2", "properties": { "orderId": "ord_10022", "totalAmount": 1200.00, "paymentMethod": "invoice" }, "source": "sdk_web", "occurredAt": "2026-08-21T16:10:00Z" },
    { "eventName": "app_launched", "userId": "e9871234-bc23-411a-8812-70b12a9c3d44", "properties": { "deviceOS": "Android 14", "appVersion": "3.4.1" }, "source": "sdk_mobile", "occurredAt": "2026-08-22T08:00:15Z" },
    { "eventName": "feature_used", "userId": "e9871234-bc23-411a-8812-70b12a9c3d44", "properties": { "featureName": "dashboard_customization" }, "source": "sdk_mobile", "occurredAt": "2026-08-22T08:12:00Z" },
    { "eventName": "upgrade_prompt_clicked", "userId": "f110c78a-5e43-4f92-b21a-6412e8910021", "properties": { "triggerLocation": "limits_banner", "targetPlan": "premium" }, "source": "sdk_web", "occurredAt": "2026-08-22T11:45:30Z" },
    { "eventName": "checkout_failed", "userId": "f110c78a-5e43-4f92-b21a-6412e8910021", "properties": { "reason": "card_declined", "attemptedPlan": "premium" }, "source": "sdk_web", "occurredAt": "2026-08-22T11:47:10Z" },
    { "eventName": "product_viewed", "userId": "b5510822-901a-42cd-bf12-111122223333", "properties": { "category": "audio", "product": "Wireless Headphones", "price": 199.00 }, "source": "sdk_mobile", "occurredAt": "2026-08-15T18:20:00Z" },
    { "eventName": "cart_added", "userId": "b5510822-901a-42cd-bf12-111122223333", "properties": { "category": "audio", "product": "Wireless Headphones", "price": 199.00, "quantity": 1 }, "source": "sdk_mobile", "occurredAt": "2026-08-15T18:22:10Z" },
    { "eventName": "feature_used", "userId": "d7719944-8111-4122-aa33-444455556666", "properties": { "featureName": "automated_reports" }, "source": "sdk_web", "occurredAt": "2026-08-19T07:11:00Z" },
    { "eventName": "upgrade_prompt_clicked", "userId": "33334444-5555-4666-8777-888899990000", "properties": { "triggerLocation": "pricing_page", "targetPlan": "premium" }, "source": "sdk_web", "occurredAt": "2026-08-17T13:00:00Z" },
    { "eventName": "app_launched", "userId": "33334444-5555-4666-8777-888899990000", "properties": { "deviceOS": "iOS 19.1", "appVersion": "3.4.0" }, "source": "sdk_mobile", "occurredAt": "2026-08-17T12:55:00Z" },
    { "eventName": "app_launched", "userId": "77778888-9999-4000-8111-222233334444", "properties": { "deviceOS": "Android 13", "appVersion": "2.1.0" }, "source": "sdk_mobile", "occurredAt": "2026-05-01T10:00:00Z" },
    { "eventName": "app_launched", "userId": "99990000-1111-4222-8333-444455556666", "properties": { "deviceOS": "Windows 11", "appVersion": "3.0.0" }, "source": "sdk_web", "occurredAt": "2026-02-01T09:00:00Z" },
    { "eventName": "product_viewed", "userId": "99990000-1111-4222-8333-444455556666", "properties": { "category": "home", "product": "Desk Lamp", "price": 45.00 }, "source": "sdk_web", "occurredAt": "2026-02-01T09:05:00Z" }
];

async function runIngestion() {
    console.log('--- Starting User Attributes Ingestion ---');
    for (const item of userAttributes) {
        try {
            const response = await axios.post(`${BASE_URL}/attributes`, item, {
                headers: getDynamicHeaders()
            });
            console.log(`[Attributes] Success for User ${item.userId}: Status ${response.status}`);
        } catch (error) {
            console.error(`[Attributes] Failed for User ${item.userId}:`, error.response?.data || error.message);
        }
    }

    console.log('\n--- Starting User Events Ingestion ---');
    for (const item of userEvents) {
        try {
            const response = await axios.post(`${BASE_URL}/events`, item, {
                headers: getDynamicHeaders()
            });
            console.log(`[Events] Success for Event '${item.eventName}' (User ${item.userId}): Status ${response.status}`);
        } catch (error) {
            console.error(`[Events] Failed for Event '${item.eventName}':`, error.response?.data || error.message);
        }
    }
}

runIngestion();