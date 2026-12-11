import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { triggerAutoTopupIfNeeded } from "@/lib/stripe";

const autoTopupState = {
  lastAutoTopupAt: null as Date | null,
  paymentIntentsCreated: 0,
  paymentsCreated: 0,
};

const stripePaymentIntentsCreate = vi.fn(async () => {
  autoTopupState.paymentIntentsCreated += 1;
  return { id: `pi_auto_${autoTopupState.paymentIntentsCreated}` };
});

vi.mock("stripe", () => {
  return {
    default: class MockStripe {
      paymentMethods = {
        list: vi.fn(async () => ({ data: [{ id: "pm_card_visa" }] })),
      };
      paymentIntents = {
        create: stripePaymentIntentsCreate,
      };
    },
  };
});

vi.mock("@/lib/db", () => ({
  prisma: {
    wallet: {
      findUnique: vi.fn(async () => ({
        id: "wallet_auto_1",
        customerId: "cust_auto_1",
        balance: new Prisma.Decimal("2.00"), // below threshold 5.00
        currency: "USD",
        autoTopupEnabled: true,
        autoTopupThreshold: new Prisma.Decimal("5.00"),
        autoTopupAmount: new Prisma.Decimal("25.00"),
        lastAutoTopupAt: autoTopupState.lastAutoTopupAt,
        customer: {
          id: "cust_auto_1",
          externalId: "cust_auto_ext",
          developerId: "dev_1",
          stripeCustomerId: "cus_stripe_123",
          developer: {
            email: "dev@aiusage.dev",
            alertSettings: null,
          },
        },
      })),
      updateMany: vi.fn(
        async ({
          data,
        }: {
          data: { lastAutoTopupAt?: Date };
        }) => {
          // Atomic cooldown claim simulation
          if (autoTopupState.lastAutoTopupAt !== null) {
            return { count: 0 };
          }
          autoTopupState.lastAutoTopupAt = data.lastAutoTopupAt ?? new Date();
          return { count: 1 };
        }
      ),
    },
    payment: {
      count: vi.fn(async () => 0),
      create: vi.fn(async () => {
        autoTopupState.paymentsCreated += 1;
        return { id: `pay_auto_${autoTopupState.paymentsCreated}` };
      }),
      update: vi.fn(async () => ({})),
    },
  },
}));

describe("Concurrent Auto Top-Up Cooldown Guard", () => {
  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock";
    autoTopupState.lastAutoTopupAt = null;
    autoTopupState.paymentIntentsCreated = 0;
    autoTopupState.paymentsCreated = 0;
    stripePaymentIntentsCreate.mockClear();
  });

  it("triggers ONLY ONE off-session PaymentIntent when 5 concurrent usage deductions drop balance below threshold", async () => {
    await Promise.all(
      Array.from({ length: 5 }, () => triggerAutoTopupIfNeeded("cust_auto_1"))
    );

    expect(autoTopupState.paymentsCreated).toBe(1);
    expect(autoTopupState.paymentIntentsCreated).toBe(1);
    expect(stripePaymentIntentsCreate).toHaveBeenCalledTimes(1);
  });
});
