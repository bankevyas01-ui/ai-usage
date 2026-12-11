# AIUsage – Smart AI Billing Platform (Phase 1)

A usage-based billing platform for AI developers and SaaS startups. Developers integrate AIUsage to track end-customer AI API token consumption, calculate per-model costs with `Decimal` precision, and atomically deduct credits from customer wallets.

## Tech Stack

- **Framework:** Next.js 14 (App Router) + TypeScript
- **Database:** PostgreSQL (Supabase, Neon, or local Postgres) + Prisma ORM
- **Auth:** NextAuth.js (Credentials provider for local/self-hosted setup)
- **UI:** Tailwind CSS + shadcn/ui-style components + Lucide icons
- **Validation:** Zod
- **Testing:** Vitest

## Setup Steps

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Update `DATABASE_URL` in `.env` with your PostgreSQL connection string and set a random `NEXTAUTH_SECRET`.

3. **Run Prisma migrations:**
   ```bash
   npx prisma migrate dev
   ```

4. **Seed demo data:**
   ```bash
   npm run seed
   ```
   This creates:
   - Demo developer login: `demo@aiusage.dev` / `password123`
   - Demo API key: `aiu_live_demo12345678901234567890123456`
   - Default model pricing (`openai/gpt-4o`, `openai/gpt-4o-mini`, `anthropic/claude-3-5-sonnet-20241022`, `google/gemini-2.5-flash`)
   - Demo customer `cust_demo_001` with a `$25.00` wallet balance

5. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) and sign in with the demo credentials or create a new account at `/signup`.

6. **Run tests:**
   ```bash
   npm test
   ```

---

## API Reference (`curl` Examples)

All `/api/v1/*` endpoints require `Authorization: Bearer <api_key>`.

### 1. Create Customer
Auto-creates a wallet with `0` balance.
```bash
curl -X POST http://localhost:3000/api/v1/customers \
  -H "Authorization: Bearer aiu_live_demo12345678901234567890123456" \
  -H "Content-Type: application/json" \
  -d '{
    "externalId": "user_42",
    "email": "bob@example.com",
    "name": "Bob Smith"
  }'
```

### 2. Get Customer
```bash
curl http://localhost:3000/api/v1/customers/user_42 \
  -H "Authorization: Bearer aiu_live_demo12345678901234567890123456"
```

### 3. Credit Customer Wallet (Manual Top-up)
```bash
curl -X POST http://localhost:3000/api/v1/customers/user_42/wallet/credit \
  -H "Authorization: Bearer aiu_live_demo12345678901234567890123456" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": "10.00",
    "referenceId": "manual_topup_001",
    "description": "Initial testing credits"
  }'
```

### 4. Get Customer Wallet & Last 20 Transactions
```bash
curl http://localhost:3000/api/v1/customers/user_42/wallet \
  -H "Authorization: Bearer aiu_live_demo12345678901234567890123456"
```

### 5. Track Usage & Deduct Wallet (Idempotent & Transactional)
```bash
curl -X POST http://localhost:3000/api/v1/usage \
  -H "Authorization: Bearer aiu_live_demo12345678901234567890123456" \
  -H "Content-Type: application/json" \
  -d '{
    "eventId": "evt_123456789",
    "customerId": "user_42",
    "provider": "openai",
    "model": "gpt-4o",
    "inputTokens": 1200,
    "outputTokens": 350,
    "metadata": { "endpoint": "/v1/chat/completions" }
  }'
```
- **Idempotency:** Repeating the same `eventId` returns `200` with the original result without charging again.
- **Insufficient credits:** Returns `402` with `{ "error": "insufficient_credits", "balance": "...", "required": "..." }` and does not create a usage event.

---

## Phase 2: Stripe Payments, Auto Top-Up & Local Webhook Testing

### 1. Apply Phase 2 Migration & Seed
```bash
npx prisma migrate deploy
npm run seed
```

### 2. Local Stripe Webhook Testing (Stripe CLI)
Install the Stripe CLI, log in, and forward events to your local server:
```bash
stripe login
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```
Copy the `whsec_...` signing secret printed by `stripe listen` into `.env` as `STRIPE_WEBHOOK_SECRET`, then trigger test events:
```bash
stripe trigger checkout.session.completed
stripe trigger payment_intent.succeeded
stripe trigger payment_intent.payment_failed
```

### 3. Phase 2 Endpoints
- `POST /api/v1/customers/:externalId/topup` — Create Stripe Checkout session (`setup_future_usage: "off_session"`)
- `PUT /api/v1/customers/:externalId/auto-topup` — Configure `{ enabled, threshold, amount }`
- `POST /api/webhooks/stripe` — Idempotent Stripe webhook handler
- `GET /api/health` — Database & service health check
- `GET /api/dashboard/export?type=usage|transactions` — CSV export
- `/portal/:token` — Hosted customer billing portal
- `/docs` — Interactive API documentation & `packages/aiusage-sdk`
