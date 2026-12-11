import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const examples = [
  {
    title: "1. Create Customer",
    curl: `curl -X POST https://your-domain.com/api/v1/customers \\
  -H "Authorization: Bearer aiu_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{"externalId":"user_42","email":"bob@example.com","name":"Bob"}'`,
    js: `await fetch("https://your-domain.com/api/v1/customers", {
  method: "POST",
  headers: {
    "Authorization": "Bearer aiu_live_...",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ externalId: "user_42", email: "bob@example.com" }),
});`,
    python: `import requests
requests.post(
  "https://your-domain.com/api/v1/customers",
  headers={"Authorization": "Bearer aiu_live_..."},
  json={"externalId": "user_42", "email": "bob@example.com"},
)`,
  },
  {
    title: "2. Send Usage Event (Idempotent + Atomic Deduction)",
    curl: `curl -X POST https://your-domain.com/api/v1/usage \\
  -H "Authorization: Bearer aiu_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{"eventId":"evt_001","customerId":"user_42","provider":"openai","model":"gpt-4o","inputTokens":1200,"outputTokens":350}'`,
    js: `import { AIUsageClient } from "aiusage-sdk";
const client = new AIUsageClient({ apiKey: "aiu_live_...", baseUrl: "https://your-domain.com" });
const res = await client.trackUsage({
  eventId: "evt_001",
  customerId: "user_42",
  provider: "openai",
  model: "gpt-4o",
  inputTokens: 1200,
  outputTokens: 350,
});`,
    python: `requests.post(
  "https://your-domain.com/api/v1/usage",
  headers={"Authorization": "Bearer aiu_live_..."},
  json={
    "eventId": "evt_001",
    "customerId": "user_42",
    "provider": "openai",
    "model": "gpt-4o",
    "inputTokens": 1200,
    "outputTokens": 350,
  },
)`,
  },
  {
    title: "3. Check Customer Wallet",
    curl: `curl https://your-domain.com/api/v1/customers/user_42/wallet \\
  -H "Authorization: Bearer aiu_live_..."`,
    js: `const wallet = await client.getWallet("user_42");`,
    python: `requests.get(
  "https://your-domain.com/api/v1/customers/user_42/wallet",
  headers={"Authorization": "Bearer aiu_live_..."},
)`,
  },
  {
    title: "4. Create Stripe Top-Up Checkout Session",
    curl: `curl -X POST https://your-domain.com/api/v1/customers/user_42/topup \\
  -H "Authorization: Bearer aiu_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{"amount":"25.00","currency":"USD","successUrl":"https://app.com/ok","cancelUrl":"https://app.com/cancel"}'`,
    js: `const session = await client.createTopupSession({
  customerId: "user_42",
  amount: "25.00",
  currency: "USD",
  successUrl: "https://app.com/ok",
  cancelUrl: "https://app.com/cancel",
});`,
    python: `requests.post(
  "https://your-domain.com/api/v1/customers/user_42/topup",
  headers={"Authorization": "Bearer aiu_live_..."},
  json={
    "amount": "25.00",
    "currency": "USD",
    "successUrl": "https://app.com/ok",
    "cancelUrl": "https://app.com/cancel",
  },
)`,
  },
];

export default function DocsPage() {
  return (
    <main className="min-h-screen bg-slate-50 py-10 px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">
              AIUsage API Reference
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Authenticate all <code>/api/v1/*</code> endpoints with{" "}
              <code>Authorization: Bearer &lt;api_key&gt;</code>.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="text-sm font-medium text-primary hover:underline"
          >
            Back to Dashboard →
          </Link>
        </div>

        {examples.map((ex) => (
          <Card key={ex.title}>
            <CardHeader>
              <CardTitle>{ex.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-xs font-semibold uppercase text-muted-foreground mb-1">
                  cURL
                </div>
                <pre className="overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">
                  {ex.curl}
                </pre>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-muted-foreground mb-1">
                  JavaScript / TypeScript (aiusage-sdk)
                </div>
                <pre className="overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">
                  {ex.js}
                </pre>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-muted-foreground mb-1">
                  Python
                </div>
                <pre className="overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">
                  {ex.python}
                </pre>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}
