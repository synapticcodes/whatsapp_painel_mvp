# Backend Instructions (Node.js + Express + Socket.IO)

**Location:** `backend/` directory
**Language:** TypeScript (Node.js 20+)
**Framework:** Express
**Real-time:** Socket.IO
**Database client:** `pg` or Prisma
**Validation:** Zod (recommended)
**File upload:** Multer (optional)

---

## Folder Structure

```
backend/
  src/
    index.ts              # Entry point
    server.ts             # Express + Socket.IO setup
    routes/
      webhook.ts          # GET /webhook (verify) + POST /webhook (events)
      api.ts              # Private API routes (conversations, messages)
    whatsapp/
      whatsappClient.ts   # Graph API wrapper (send, mark read, media)
    realtime/
      socket.ts           # Socket.IO server logic
    db/
      pool.ts             # Postgres connection pool
      queries.ts          # DB access layer (upsert contacts, insert messages, etc.)
    middleware/
      auth.ts             # Basic Auth or JWT middleware
      rawBody.ts          # Preserve raw body for signature verification
  package.json
  tsconfig.json
```

---

## Environment Variables (Railway)

```bash
# Server
PORT=3000
NODE_ENV=production
FRONTEND_ORIGIN=https://<your-netlify-site>.netlify.app

# Auth (choose Basic or JWT)
BASIC_AUTH_USER=admin
BASIC_AUTH_PASS=<strong-password>

# Neon
DATABASE_URL=postgres://...

# WhatsApp / Meta
GRAPH_API_VERSION=v21.0
WHATSAPP_ACCESS_TOKEN=<permanent-token>
WHATSAPP_PHONE_NUMBER_ID=<phone-number-id>
WHATSAPP_WABA_ID=<waba-id>
WHATSAPP_VERIFY_TOKEN=<random-string>

# Webhook security
META_APP_SECRET=<facebook-app-secret>
```

**Production URLs:**
- Frontend (Netlify): https://waba-frontend.netlify.app
- Backend (Railway): https://waba-frontend-production.up.railway.app

---

## HTTP Routes

### Public (Meta Webhooks)

#### `GET /webhook`
- **Purpose:** Verify webhook challenge
- **Logic:**
  ```ts
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Forbidden');
  ```

#### `POST /webhook`
- **Purpose:** Receive message/status events
- **Middleware:** `rawBody` middleware (preserve raw body bytes for signature validation)
- **Signature validation:**
  ```ts
  const signature = req.headers['x-hub-signature-256'];
  const expected = 'sha256=' + crypto.createHmac('sha256', META_APP_SECRET).update(rawBody).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return res.status(403).send('Invalid signature');
  }
  ```
- **Processing:**
  - Parse `entry[].changes[].value`
  - If `messages[]` present → inbound message (see `WHATSAPP_API.md` for payload shape)
  - If `statuses[]` present → status update (sent/delivered/read/failed)
  - Store raw payload in `webhook_events` table
  - Upsert `contacts`, `conversations`, `messages`
  - Emit Socket.IO events: `message_new`, `conversation_upsert`, `message_status`
- **Response:** MUST return 200 quickly (within 5 seconds)

### Private (Frontend API)

All routes MUST require auth middleware.

#### `GET /healthz`
- Returns `200 OK` + DB connectivity status

#### `GET /api/conversations`
- **Response:** Array of conversations ordered by `last_message_at DESC`
- **DTO:**
  ```ts
  {
    id: string;
    contact: { id: string; waId: string; displayName?: string };
    lastMessageAt?: string;
    unreadCount: number;
    lastMessagePreview?: string;
  }
  ```

#### `GET /api/conversations/:conversationId/messages?limit=50&before=<messageId>`
- **Response:** Paginated message list (oldest first within page)
- **DTO:**
  ```ts
  {
    id: string;
    conversationId: string;
    waMessageId?: string;
    direction: 'inbound' | 'outbound';
    type: 'text' | 'image' | 'document' | 'audio' | 'unknown';
    textBody?: string;
    mediaId?: string;
    mediaFilename?: string;
    status: 'received' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
    createdAt: string;
    timestampWa?: string;
    replyToWaMessageId?: string;
  }
  ```

#### `POST /api/messages`
- **Body:**
  ```json
  {
    "conversationId": "uuid",
    "type": "text",
    "text": "Hello!",
    "replyToMessageId": "optional-uuid"
  }
  ```
- **Logic:**
  1. Validate 24-hour window (check last inbound timestamp)
  2. Call `whatsappClient.sendTextMessage()`
  3. Insert into `messages` table with status `sent`
  4. Emit `message_new` to Socket.IO clients
  5. Return message DTO

#### `GET /api/templates?limit=100`
- **Response:** Template list from Meta API
- **Fields:** `name`, `language`, `status`, `components`

#### `POST /api/messages/template`
- **Body:**
  ```json
  {
    "conversationId": "uuid",
    "templateName": "order_update",
    "languageCode": "pt_BR",
    "bodyParams": ["Maria", "12345"]
  }
  ```
- **Logic:**
  1. Call `whatsappClient.sendTemplateMessage()`
  2. Insert into `messages` table with type `template`
  3. Emit `message_new` to Socket.IO clients
  4. Return message DTO

#### `POST /api/conversations/:conversationId/mark-read`
- **Logic:**
  1. Reset `unread_count` to 0 in DB
  2. Optionally call `whatsappClient.markMessageRead()` for latest inbound message
  3. Emit `conversation_upsert`

#### `POST /api/media/upload` (optional)
- **Body:** multipart/form-data with file
- **Logic:**
  1. Upload to WhatsApp via `whatsappClient.uploadMedia()`
  2. Get `media_id`
  3. Send media message via Graph API
  4. Insert into `messages` table
  5. Emit `message_new`

#### `GET /api/media/:mediaId/proxy` (optional)
- **Logic:**
  1. Call `whatsappClient.getMediaUrl(mediaId)` → get temporary URL
  2. Fetch media bytes with Authorization header
  3. Stream to browser with correct Content-Type

---

## Socket.IO Events

### Server → Client
- `conversation_upsert` — update sidebar (last message, unread count)
- `message_new` — new inbound or outbound message
- `message_status` — status update (sent → delivered → read)
- `error` — recoverable errors

### Client → Server
- `subscribe` `{ conversationId }` — join room for real-time updates
- `unsubscribe` `{ conversationId }` — leave room

---

## Auth Middleware

### Option A: Basic Auth (Simplest)
```ts
export function basicAuth(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Basic ')) {
    return res.status(401).set('WWW-Authenticate', 'Basic').send('Unauthorized');
  }
  const [user, pass] = Buffer.from(auth.slice(6), 'base64').toString().split(':');
  if (user === process.env.BASIC_AUTH_USER && pass === process.env.BASIC_AUTH_PASS) {
    return next();
  }
  return res.status(401).send('Unauthorized');
}
```

### Option B: JWT (Better UX)
- `POST /api/auth/login` → verify password → return JWT
- Frontend stores JWT in localStorage
- All requests include `Authorization: Bearer <jwt>`

---

## WhatsApp Client Module (`whatsapp/whatsappClient.ts`)

### Configuration
```ts
const config = {
  graphApiVersion: process.env.GRAPH_API_VERSION,
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
  accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
  wabaId: process.env.WHATSAPP_WABA_ID,
};
```

### `sendTextMessage(to: string, text: string, replyToWaMessageId?: string)`
- **Endpoint:** `POST https://graph.facebook.com/{version}/{phoneNumberId}/messages`
- **Payload:**
  ```json
  {
    "messaging_product": "whatsapp",
    "to": "5511999999999",
    "type": "text",
    "text": { "body": "Hello!" },
    "context": { "message_id": "wamid..." }  // if reply
  }
  ```
- **Response:** Extract `messages[0].id` (wa_message_id)
- **Error handling:** Log and re-throw with user-friendly message

### `markMessageRead(waMessageId: string)`
- **Endpoint:** `POST https://graph.facebook.com/{version}/{phoneNumberId}/messages`
- **Payload:**
  ```json
  {
    "messaging_product": "whatsapp",
    "status": "read",
    "message_id": "wamid.INBOUND_ID"
  }
  ```

### `uploadMedia(file: Buffer, mimeType: string)` (optional)
- **Endpoint:** `POST https://graph.facebook.com/{version}/{phoneNumberId}/media`
- **Form data:** `file`, `type`, `messaging_product=whatsapp`
- **Response:** `{ id: "media-id" }`

### `getMediaUrl(mediaId: string)` (optional)
- **Endpoint:** `GET https://graph.facebook.com/{version}/{mediaId}`
- **Response:** `{ url: "https://..." }`

### `downloadMedia(url: string)` (optional)
- **Endpoint:** `GET {url}` with `Authorization: Bearer <token>`
- **Response:** Binary stream

---

## Deployment (Railway)

1. Create Railway project from GitHub repo
2. Set all environment variables
3. Expose port (Railway auto-detects `PORT`)
4. Verify `/healthz` returns 200
5. Configure Meta webhook:
   - Callback: `https://<railway>/webhook`
   - Verify token: same as `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to field: `messages`

---

## Testing

### Unit Tests
- Webhook payload parsing (messages + statuses)
- Signature verification (valid/invalid/missing)
- DB upsert logic (idempotency)

### Integration Tests
- Send message → verify Graph API response
- Webhook POST → DB insert → Socket.IO emit

### Manual E2E
- Send WhatsApp message to business number
- Confirm UI updates in real time
- Reply from UI; confirm user receives message

---

## Common Errors

### Outside 24-hour window
- Detect early (compare `now()` vs `last_inbound_timestamp + 24h`)
- Return 400 with `{ error: { code: 'OUTSIDE_WINDOW', message: 'Outside customer service window. Use a template.' } }`

### Token issues
- Graph API returns 401/403 → log error, surface in UI, do not retry

### Duplicate webhooks
- `messages.wa_message_id UNIQUE` constraint prevents duplicates
- Always respond 200 to avoid retry storms

---

## Code Standards

- **Language:** TypeScript (strict mode)
- **Style:** Prettier (2-space indent)
- **Error handling:** Try/catch in async routes; log with structured format (request ID, wa_message_id, event type)
- **Secrets:** NEVER log `WHATSAPP_ACCESS_TOKEN` or full message bodies in production
- **Commit messages:** `<type>: <description>` (e.g., `feat: add webhook signature validation`)
- **PR expectations:** Include unit tests for new logic; update README if adding env vars
