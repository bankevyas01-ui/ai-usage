import { describe, it, expect, vi, beforeEach } from "vitest";
import { PaymentStatus, PaymentType, Prisma } from "@prisma/client";
import { POST as webhookPost } from "@/app/api/webhooks/stripe/route";

const webhookState = {
  processedEvents: new Set<string>(),
  payments: new Map<
    string,
    {
      id: string;
      customerId: string;
      stripePaymentIntentId: string | null;
      stripeCheckoutSessionId: string | null;
      amount: Prisma.Decimal;
      currency: string;
      status: PaymentStatus;
      type: PaymentType;
    }
  >(),
  walletBalance: new Prisma.Decimal("10.00000000"),
  autoTopupEnabled: true,
  lowBalanceAlertSent: true,
  transactions: [] as Array<{ amount: Prisma.Decimal; balanceAfter: Prisma.Decimal }>,
  emailsSent: [] as Array<{ to: string; subject?: string }>,
};

vi.mock("@/lib/email", () => ({
  sendLowBalanceAlert: vi.fn(async () => {}),
  sendPaymentFailedEmail: vi.fn(async (params: { to: string }) => {
    webhookState.emailsSent.push({ to: params.to });
  }),
}));

vi.mock("@/lib/stripe", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stripe")>();
  return {
    ...actual,
    getStripe: () => ({
      webhooks: {
        constructEvent: (rawBody: string, signature: string) => {
          if (signature !== "valid_sig") {
            throw new Error("Invalid signature");
          }
          return JSON.parse(rawBody);
        },
      },
    }),
  };
});

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        processedWebhookEvent: {
          findUnique: async ({
            where,
          }: {
            where: { stripeEventId: string };
          }) =>
            webhookState.processedEvents.has(where.stripeEventId)
              ? { id: where.stripeEventId }
              : null,
          create: async ({
            data,
          }: {
            data: { stripeEventId: string; type: string };
          }) => {
            webhookState.processedEvents.add(data.stripeEventId);
            return data;
          },
        },
        payment: {
          findUnique: async ({
            where,
          }: {
            where: {
              id?: string;
              stripePaymentIntentId?: string;
              stripeCheckoutSessionId?: string;
            };
          }) => {
            for (const p of Array.from(webhookState.payments.values())) {
              if (
                (where.id && p.id === where.id) ||
                (where.stripePaymentIntentId &&
                  p.stripePaymentIntentId === where.stripePaymentIntentId) ||
                (where.stripeCheckoutSessionId &&
                  p.stripeCheckoutSessionId === where.stripeCheckoutSessionId)
              ) {
                return p;
              }
            }
            return null;
          },
          update: async ({
            where,
            data,
          }: {
            where: { id: string };
            data: { status?: PaymentStatus; stripePaymentIntentId?: string };
          }) => {
            const p = webhookState.payments.get(where.id)!;
            if (data.status) p.status = data.status;
            if (data.stripePaymentIntentId) {
              p.stripePaymentIntentId = data.stripePaymentIntentId;
            }
            return p;
          },
        },
        $queryRaw: async () => [
          {
            id: "wallet_1",
            balance: webhookState.walletBalance,
            currency: "USD",
          },
        ],
        wallet: {
          update: async ({
            data,
          }: {
            data: { balance?: Prisma.Decimal; lowBalanceAlertSent?: boolean };
          }) => {
            if (data.balance !== undefined) {
              webhookState.walletBalance = new Prisma.Decimal(data.balance);
            }
            if (data.lowBalanceAlertSent !== undefined) {
              webhookState.lowBalanceAlertSent = data.lowBalanceAlertSent;
            }
            return { id: "wallet_1", balance: webhookState.walletBalance };
          },
          updateMany: async ({
            data,
          }: {
            data: { autoTopupEnabled?: boolean };
          }) => {
            if (data.autoTopupEnabled !== undefined) {
              webhookState.autoTopupEnabled = data.autoTopupEnabled;
            }
            return { count: 1 };
          },
        },
        walletTransaction: {
          create: async ({
            data,
          }: {
            data: { amount: Prisma.Decimal; balanceAfter: Prisma.Decimal };
          }) => {
            webhookState.transactions.push({
              amount: new Prisma.Decimal(data.amount),
              balanceAfter: new Prisma.Decimal(data.balanceAfter),
            });
            return data;
          },
        },
        customer: {
          findUnique: async () => ({
            id: "cust_1",
            externalId: "user_42",
            email: "user42@example.com",
            developer: {
              email: "dev@aiusage.dev",
              alertSettings: null,
            },
          }),
        },
      };

      return fn(tx);
    }),
  },
}));

describe("POST /api/webhooks/stripe", () => {
  beforeEach(() => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    webhookState.processedEvents.clear();
    webhookState.payments.clear();
    webhookState.walletBalance = new Prisma.Decimal("10.00000000");
    webhookState.autoTopupEnabled = true;
    webhookState.lowBalanceAlertSent = true;
    webhookState.transactions = [];
    webhookState.emailsSent = [];
  });

  it("rejects invalid Stripe webhook signatures with 400", async () => {
    const req = new Request("http://localhost:3000/api/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": "bad_sig" },
      body: JSON.stringify({ id: "evt_bad", type: "checkout.session.completed" }),
    });

    const res = await webhookPost(req);
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error).toBe("invalid_signature");
  });

  it("enforces webhook idempotency: same event sent twice credits wallet only once", async () => {
    webhookState.payments.set("pay_1", {
      id: "pay_1",
      customerId: "cust_1",
      stripePaymentIntentId: null,
      stripeCheckoutSessionId: "cs_test_1",
      amount: new Prisma.Decimal("25.00000000"),
      currency: "USD",
      status: PaymentStatus.PENDING,
      type: PaymentType.MANUAL_TOPUP,
    });

    const eventPayload = JSON.stringify({
      id: "evt_stripe_unique_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_1",
          payment_status: "paid",
          payment_intent: "pi_test_1",
          amount_total: 2500,
          currency: "usd",
          metadata: { paymentId: "pay_1", customerId: "cust_1" },
        },
      },
    });

    const res1 = await webhookPost(
      new Request("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": "valid_sig" },
        body: eventPayload,
      })
    );
    expect(res1.status).toBe(200);
    expect(webhookState.walletBalance.toFixed(2)).toBe("35.00");
    expect(webhookState.lowBalanceAlertSent).toBe(false);
    expect(webhookState.transactions).toHaveLength(1);

    // Duplicate delivery
    const res2 = await webhookPost(
      new Request("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": "valid_sig" },
        body: eventPayload,
      })
    );
    expect(res2.status).toBe(200);
    expect(webhookState.walletBalance.toFixed(2)).toBe("35.00");
    expect(webhookState.transactions).toHaveLength(1);
  });

  it("handles payment_intent.payment_failed: marks FAILED, disables auto top-up, and sends email", async () => {
    webhookState.payments.set("pay_auto_1", {
      id: "pay_auto_1",
      customerId: "cust_1",
      stripePaymentIntentId: "pi_fail_1",
      stripeCheckoutSessionId: null,
      amount: new Prisma.Decimal("20.00000000"),
      currency: "USD",
      status: PaymentStatus.PENDING,
      type: PaymentType.AUTO_TOPUP,
    });

    const res = await webhookPost(
      new Request("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": "valid_sig" },
        body: JSON.stringify({
          id: "evt_fail_1",
          type: "payment_intent.payment_failed",
          data: {
            object: {
              id: "pi_fail_1",
              metadata: { paymentId: "pay_auto_1" },
              last_payment_error: { message: "Your card was declined." },
            },
          },
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(webhookState.payments.get("pay_auto_1")?.status).toBe(
      PaymentStatus.FAILED
    );
    expect(webhookState.autoTopupEnabled).toBe(false);
    expect(webhookState.emailsSent).toHaveLength(1);
    expect(webhookState.emailsSent[0].to).toBe("user42@example.com");
  });
});
