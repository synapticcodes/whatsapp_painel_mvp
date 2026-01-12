# WhatsApp Cloud API Instructions

**Provider:** Meta (Facebook)
**Base URL:** `https://graph.facebook.com/{version}/`
**Version:** `v21.0` (configurable via `GRAPH_API_VERSION`)
**Authentication:** Bearer token (`WHATSAPP_ACCESS_TOKEN`)

---

## Key Concepts

### Phone Number ID
- Used in most endpoints: `/{PHONE_NUMBER_ID}/messages`, `/{PHONE_NUMBER_ID}/media`
- Get from Meta Business Manager → WhatsApp → Phone Numbers

### WABA (WhatsApp Business Account)
- Parent entity for phone numbers
- Used for admin operations (subscriptions, templates)

### Customer Service Window
- ~24 hours after user's last inbound message
- Free-form messages allowed within window
- Outside window: MUST use pre-approved message templates

### Webhooks
- **Only** way to receive messages (no fetch endpoint)
- Requires public HTTPS URL
- Meta sends POST with `X-Hub-Signature-256` header for validation

---

## Endpoints

### Send Text Message

**Endpoint:** `POST /{PHONE_NUMBER_ID}/messages`

**Request:**
```json
{
  "messaging_product": "whatsapp",
  "to": "5511999999999",
  "type": "text",
  "text": { "body": "Hello!" }
}
```

**Reply-to (quote context):**
```json
{
  "messaging_product": "whatsapp",
  "to": "5511999999999",
  "context": { "message_id": "wamid.INBOUND_OR_OUTBOUND_ID" },
  "type": "text",
  "text": { "body": "Replying to your message" }
}
```

**Response:**
```json
{
  "messaging_product": "whatsapp",
  "contacts": [{ "input": "5511999999999", "wa_id": "5511999999999" }],
  "messages": [{ "id": "wamid.HBgNNTUxMTk5OTk5OTk5ORU..." }]
}
```

**Extract:** `messages[0].id` → store as `wa_message_id`

---

### Mark Message as Read

**Endpoint:** `POST /{PHONE_NUMBER_ID}/messages`

**Request:**
```json
{
  "messaging_product": "whatsapp",
  "status": "read",
  "message_id": "wamid.INBOUND_MESSAGE_ID"
}
```

**Response:** `{ "success": true }`

---

### Upload Media

**Endpoint:** `POST /{PHONE_NUMBER_ID}/media`

**Request:** multipart/form-data
- `file` (binary)
- `type` (MIME type, e.g., `image/jpeg`)
- `messaging_product=whatsapp`

**Response:**
```json
{
  "id": "media-id-12345"
}
```

---

### Send Media Message (Image)

**Endpoint:** `POST /{PHONE_NUMBER_ID}/messages`

**Request:**
```json
{
  "messaging_product": "whatsapp",
  "to": "5511999999999",
  "type": "image",
  "image": {
    "id": "media-id-12345",
    "caption": "Optional caption"
  }
}
```

**Also supported:** `document`, `audio`, `video` (same structure)

---

### Retrieve Media URL

**Endpoint:** `GET /{MEDIA_ID}`

**Response:**
```json
{
  "url": "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=...",
  "mime_type": "image/jpeg",
  "sha256": "...",
  "file_size": 12345,
  "id": "media-id-12345"
}
```

**Note:** URL is temporary (expires after a few minutes)

---

### Download Media

**Endpoint:** `GET {url}` (from previous step)

**Headers:** `Authorization: Bearer {WHATSAPP_ACCESS_TOKEN}`

**Response:** Binary stream (image/jpeg, application/pdf, etc.)

**Backend implementation:** Proxy this to frontend (do not expose token client-side)

---

### Delete Media (Optional)

**Endpoint:** `DELETE /{MEDIA_ID}`

**Response:** `{ "success": true }`

---

## Webhook Payloads

### Verification (GET /webhook)

**Query params:**
- `hub.mode=subscribe`
- `hub.verify_token=<your-verify-token>`
- `hub.challenge=<random-string>`

**Response:** Echo `hub.challenge` if token matches

---

### Inbound Message (POST /webhook)

**Payload structure:**
```json
{
  "object": "whatsapp_business_account",
  "entry": [
    {
      "id": "<WABA_ID>",
      "changes": [
        {
          "field": "messages",
          "value": {
            "messaging_product": "whatsapp",
            "metadata": {
              "display_phone_number": "15551234567",
              "phone_number_id": "<PHONE_NUMBER_ID>"
            },
            "contacts": [
              {
                "wa_id": "5511999999999",
                "profile": { "name": "John Doe" }
              }
            ],
            "messages": [
              {
                "from": "5511999999999",
                "id": "wamid.INBOUND_ID",
                "timestamp": "1700000000",
                "type": "text",
                "text": { "body": "Hello" }
              }
            ]
          }
        }
      ]
    }
  ]
}
```

**Extract:**
- `contacts[0].wa_id` → contact `wa_id`
- `contacts[0].profile.name` → contact `display_name`
- `messages[0].id` → `wa_message_id`
- `messages[0].from` → same as `wa_id`
- `messages[0].type` → `text`, `image`, `document`, etc.
- `messages[0].text.body` → message text (if type=text)
- `messages[0].timestamp` → Unix timestamp (convert to `TIMESTAMPTZ`)

**Media messages:**
- `messages[0].image.id` → `media_id` (call retrieve media URL to get download link)
- `messages[0].image.mime_type` → `media_mime_type`
- `messages[0].image.filename` → `media_filename` (optional)

---

### Status Update (POST /webhook)

**Payload structure:**
```json
{
  "object": "whatsapp_business_account",
  "entry": [
    {
      "id": "<WABA_ID>",
      "changes": [
        {
          "field": "messages",
          "value": {
            "messaging_product": "whatsapp",
            "metadata": { "phone_number_id": "<PHONE_NUMBER_ID>" },
            "statuses": [
              {
                "id": "wamid.OUTBOUND_ID",
                "status": "delivered",
                "timestamp": "1700000010",
                "recipient_id": "5511999999999"
              }
            ]
          }
        }
      ]
    }
  ]
}
```

**Extract:**
- `statuses[0].id` → `wa_message_id` (find in `messages` table)
- `statuses[0].status` → `sent` | `delivered` | `read` | `failed`
- `statuses[0].timestamp` → Unix timestamp
- `statuses[0].errors` (if failed) → `{ code, title, message }`

**Update:** Find message by `wa_message_id`, update `status` field, emit `message_status` to Socket.IO

---

## Signature Validation

**Header:** `X-Hub-Signature-256: sha256=<hex>`

**Validation:**
```ts
const signature = req.headers['x-hub-signature-256'];
const expected = 'sha256=' + crypto.createHmac('sha256', META_APP_SECRET).update(rawBody).digest('hex');
if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
  return res.status(403).send('Invalid signature');
}
```

**Important:** Requires raw body bytes (use middleware to preserve before JSON parsing)

---

## Error Handling

### Common errors

| HTTP Status | Error Code | Meaning |
|-------------|------------|---------|
| 401         | 190        | Invalid access token |
| 403         | 200        | Permission denied (check WABA permissions) |
| 400         | 131026     | Message undeliverable (user blocked you, invalid phone number) |
| 400         | 131047     | Re-engagement message required (outside 24h window) |
| 429         | 4          | Rate limit exceeded (back off exponentially) |

### Backend handling
- Log full error response (status code + body)
- Store in `messages.error_code` and `messages.error_message`
- Emit `message_status` with `status='failed'`
- Surface user-friendly message in UI

---

## Rate Limits

- **Tier 1 (default):** 1,000 conversations per 24 hours
- **Tier 2+:** Request increase via Meta Business Manager
- **Per-message rate limit:** ~80 messages/second (burst)

**Backend strategy:** Implement exponential backoff on 429 errors

---

## Official References

- **Postman Collections:**
  - Messages: https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-fbe3952c-c67c-4a5c-941d-0be9613cbc19
  - Media: https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-93c1389b-9c0f-489a-909e-aa7f877132dc
  - Webhooks: https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-b67e5527-170f-485c-a8e3-9d7a31ffa04f

- **Documentation:** https://developers.facebook.com/docs/whatsapp/cloud-api

---

## Testing

### Manual testing
1. Send message to your business number from personal WhatsApp
2. Verify webhook POST arrives at backend
3. Verify message appears in UI
4. Reply from UI
5. Verify user receives message

### Sandbox mode
- Use test phone numbers (no real WhatsApp account required)
- Limited to 5 test users
- Useful for automated tests

---

## Security

- NEVER expose `WHATSAPP_ACCESS_TOKEN` in frontend
- ALWAYS validate `X-Hub-Signature-256` header
- Store tokens in environment variables (not in code)
- Use permanent system user token (not temporary user token)

---

## Common Issues

### "Message undeliverable"
- User blocked your number
- Invalid phone number format (must be international format, no + or spaces)

### "Re-engagement message required"
- Outside 24-hour window
- Use message template instead

### Webhook not receiving events
- Verify callback URL is publicly accessible (HTTPS)
- Check webhook subscription in Meta Business Manager
- Verify `hub.verify_token` matches

### Media download fails
- URL expires quickly (~5 minutes)
- Fetch immediately after receiving webhook
- Cache or proxy to avoid re-fetching
