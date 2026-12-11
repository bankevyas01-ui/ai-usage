import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { POST as usagePost } from "@/app/api/v1/usage/route";

// In-memory transactional store simulating PostgreSQL + SELECT ... FOR UPDATE
interface MockState {
  walletBalance: Prisma.Decimal;
  usageEvents: Map<
    string,
    {
      eventId: string;
      developerId: string;
      customerId: string;
      cost: Prisma.Decimal;
    }
  >;
  transactions: Array<{
    id: string;
    amount: Prisma.Decimal;
    balanceAfter: Prisma.Decimal;
    referenceId: string;
  }>;
  walletLock: Promise<void>;
}

const state: MockState = {
  walletBalance: new Prisma.Decimal("0.02000000"),
  usageEvents: new Map(),
  transactions: [],
  walletLock: Promise.resolve(),
};

function acquireWalletLock(): Promise<() => void> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = state.walletLock;
  state.walletLock = prev.then(() => next);
  return prev.then(() => release);
}

vi.mock("@/lib/db", async () => {
  const { createHash } = await import("crypto");
  const RAW_KEY = "aiu_live_testkey123456789012345678901234";
  const KEY_HASH = createHash("sha256").update(RAW_KEY).digest("hex");

  return {
    prisma: {
      apiKey: {
        findUnique: vi.fn(async ({ where }: { where: { keyHash: string } }) => {
          if (where.keyHash === KEY_HASH) {
            return {
              id: "key_1",
              developerId: "dev_1",
              lastUsedAt: new Date(),
              revokedAt: null,
            };
          }
          return null;
        }),
        update: vi.fn(async () => ({})),
      },
      modelPricing: {
        findUnique: vi.fn(async () => ({
          id: "price_1",
          developerId: "dev_1",
          provider: "openai",
          model: "gpt-4o",
          // $0.0025/1K input, $0.0100/1K output
          inputPricePer1K: new Prisma.Decimal("0.0025"),
          outputPricePer1K: new Prisma.Decimal("0.0100"),
          currency: "USD",
          createdAt: new Date(),
        })),
      },
      usageEvent: {
        findUnique: vi.fn(async ({ where }: { where: { eventId: string } }) => {
          const ev = state.usageEvents.get(where.eventId);
          if (!ev) return null;
          return {
            ...ev,
            customer: {
              wallet: { id: "wallet_1", balance: state.walletBalance },
            },
          };
        }),
      },
      walletTransaction: {
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { referenceId: string };
          }) => {
            const found = state.transactions.find(
              (t) => t.referenceId === where.referenceId
            );
            return found ? { balanceAfter: found.balanceAfter } : null;
          }
        ),
      },
      $transaction: vi.fn(
        async (fn: (tx: unknown) => Promise<unknown>) => {
          // Simulate row-level lock serialization on the wallet
          const release = await acquireWalletLock();
          try {
            const tx = {
              usageEvent: {
                findUnique: async ({
                  where,
                }: {
                  where: { eventId: string };
                }) => {
                  const ev = state.usageEvents.get(where.eventId);
                  if (!ev) return null;
                  return {
                    ...ev,
                    customer: {
                      wallet: { id: "wallet_1", balance: state.walletBalance },
                    },
                  };
                },
                create: async ({
                  data,
                }: {
                  data: {
                    eventId: string;
                    developerId: string;
                    customerId: string;
                    cost: Prisma.Decimal;
                  };
                }) => {
                  if (state.usageEvents.has(data.eventId)) {
                    throw { code: "P2002" };
                  }
                  state.usageEvents.set(data.eventId, {
                    eventId: data.eventId,
                    developerId: data.developerId,
                    customerId: data.customerId,
                    cost: new Prisma.Decimal(data.cost),
                  });
                  return data;
                },
              },
              customer: {
                findUnique: async () => ({ id: "cust_internal_1" }),
              },
              $queryRaw: async () => [
                {
                  id: "wallet_1",
                  balance: state.walletBalance,
                  currency: "USD",
                },
              ],
              wallet: {
                update: async ({
                  data,
                }: {
                  data: { balance: Prisma.Decimal };
                }) => {
                  state.walletBalance = new Prisma.Decimal(data.balance);
                  return { id: "wallet_1", balance: state.walletBalance };
                },
              },
              walletTransaction: {
                findFirst: async ({
                  where,
                }: {
                  where: { referenceId: string };
                }) => {
                  const found = state.transactions.find(
                    (t) => t.referenceId === where.referenceId
                  );
                  return found ? { balanceAfter: found.balanceAfter } : null;
                },
                create: async ({
                  data,
                }: {
                  data: {
                    amount: Prisma.Decimal;
                    balanceAfter: Prisma.Decimal;
                    referenceId: string;
                  };
                }) => {
                  const record = {
                    id: `tx_${state.transactions.length + 1}`,
                    amount: new Prisma.Decimal(data.amount),
                    balanceAfter: new Prisma.Decimal(data.balanceAfter),
                    referenceId: data.referenceId,
                  };
                  state.transactions.push(record);
                  return record;
                },
              },
            };

            return await fn(tx);
          } finally {
            release();
          }
        }
      ),
    },
  };
});

function makeUsageRequest(body: Record<string, unknown>, ip = "127.0.0.1") {
  return new Request("http://localhost:3000/api/v1/usage", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer aiu_live_testkey123456789012345678901234",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/v1/usage", () => {
  beforeEach(() => {
    state.walletBalance = new Prisma.Decimal("0.02000000");
    state.usageEvents.clear();
    state.transactions = [];
  });

  it("charges the wallet, creates UsageEvent + WalletTransaction, and returns 201", async () => {
    // 1200 in ($0.003) + 350 out ($0.0035) = $0.0065
    const req = makeUsageRequest({
      eventId: "evt_001",
      customerId: "cust_demo_001",
      provider: "openai",
      model: "gpt-4o",
      inputTokens: 1200,
      outputTokens: 350,
    });

    const res = await usagePost(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json).toEqual({
      eventId: "evt_001",
      cost: "0.00650000",
      remainingBalance: "0.01350000",
    });
    expect(state.usageEvents.size).toBe(1);
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0].amount.toFixed(8)).toBe("-0.00650000");
  });

  it("handles idempotency: duplicate eventId returns 200 and does NOT charge again", async () => {
    const payload = {
      eventId: "evt_idem_001",
      customerId: "cust_demo_001",
      provider: "openai",
      model: "gpt-4o",
      inputTokens: 1000,
      outputTokens: 1000, // $0.0025 + $0.0100 = $0.0125
    };

    const firstRes = await usagePost(makeUsageRequest(payload));
    expect(firstRes.status).toBe(201);
    const firstJson = await firstRes.json();
    expect(firstJson.remainingBalance).toBe("0.00750000");

    // Replay same eventId
    const secondRes = await usagePost(makeUsageRequest(payload));
    expect(secondRes.status).toBe(200);
    const secondJson = await secondRes.json();
    expect(secondJson).toEqual(firstJson);

    // Still only 1 event and 1 transaction
    expect(state.usageEvents.size).toBe(1);
    expect(state.transactions).toHaveLength(1);
    expect(state.walletBalance.toFixed(8)).toBe("0.00750000");
  });

  it("returns 402 insufficient_credits and does not create a usage event", async () => {
    // 10000 in ($0.025) + 0 out = $0.025 > $0.020 balance
    const req = makeUsageRequest({
      eventId: "evt_over_001",
      customerId: "cust_demo_001",
      provider: "openai",
      model: "gpt-4o",
      inputTokens: 10000,
      outputTokens: 0,
    });

    const res = await usagePost(req);
    const json = await res.json();

    expect(res.status).toBe(402);
    expect(json.error).toBe("insufficient_credits");
    expect(json.balance).toBe("0.02000000");
    expect(json.required).toBe("0.02500000");
    expect(state.usageEvents.size).toBe(0);
    expect(state.transactions).toHaveLength(0);
  });

  it("handles concurrent requests safely under wallet row lock without overdrawing", async () => {
    // Balance is $0.0200. Each request costs $0.0085 (1000 in = $0.0025, 600 out = $0.0060).
    // At most 2 of 5 concurrent requests can succeed ($0.0170), leaving $0.0030.
    const requests = Array.from({ length: 5 }, (_, idx) =>
      usagePost(
        makeUsageRequest(
          {
            eventId: `evt_concurrent_${idx}`,
            customerId: "cust_demo_001",
            provider: "openai",
            model: "gpt-4o",
            inputTokens: 1000,
            outputTokens: 600,
          },
          `10.0.0.${idx + 1}`
        )
      )
    );

    const responses = await Promise.all(requests);
    const statuses = responses.map((r) => r.status);

    const successes = statuses.filter((s) => s === 201);
    const insufficient = statuses.filter((s) => s === 402);

    expect(successes).toHaveLength(2);
    expect(insufficient).toHaveLength(3);
    expect(state.usageEvents.size).toBe(2);
    expect(state.transactions).toHaveLength(2);
    expect(state.walletBalance.toFixed(8)).toBe("0.00300000");
  });

  it("handles 10 concurrent duplicate eventId requests: 1 event, 1 deduction, identical bodies, historical balanceAfter (F2)", async () => {
    const payload = {
      eventId: "evt_dup_race_10",
      customerId: "cust_demo_001",
      provider: "openai",
      model: "gpt-4o",
      inputTokens: 1000,
      outputTokens: 0, // $0.0025
    };

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        usagePost(makeUsageRequest(payload, `10.2.0.${idx + 1}`))
      )
    );

    const bodies = await Promise.all(responses.map((r) => r.json()));
    for (const res of responses) {
      expect([200, 201]).toContain(res.status);
    }
    for (const body of bodies) {
      expect(body).toEqual({
        eventId: "evt_dup_race_10",
        cost: "0.00250000",
        remainingBalance: "0.01750000",
      });
    }

    expect(state.usageEvents.size).toBe(1);
    expect(state.transactions).toHaveLength(1);
    expect(state.walletBalance.toFixed(8)).toBe("0.01750000");

    // Charge a second event, then replay the first eventId and verify historical balanceAfter is returned
    await usagePost(
      makeUsageRequest(
        { ...payload, eventId: "evt_second_charge" },
        "10.2.0.50"
      )
    );
    expect(state.walletBalance.toFixed(8)).toBe("0.01500000");

    const replayFirst = await usagePost(makeUsageRequest(payload, "10.2.0.51"));
    expect(replayFirst.status).toBe(200);
    expect(await replayFirst.json()).toEqual({
      eventId: "evt_dup_race_10",
      cost: "0.00250000",
      remainingBalance: "0.01750000",
    });
  });

  it("rejects usage metadata larger than 16 KB with 400 validation_error (F8)", async () => {
    const req = makeUsageRequest(
      {
        eventId: "evt_big_meta",
        customerId: "cust_demo_001",
        provider: "openai",
        model: "gpt-4o",
        inputTokens: 100,
        outputTokens: 100,
        metadata: { blob: "x".repeat(20_000) },
      },
      "10.3.0.1"
    );

    const res = await usagePost(req);
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error).toBe("validation_error");
  });
});
