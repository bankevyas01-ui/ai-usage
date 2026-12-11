import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma, WalletTransactionType } from "@prisma/client";
import { POST as createCustomerPost } from "@/app/api/v1/customers/route";
import { GET as getCustomerGet } from "@/app/api/v1/customers/[externalId]/route";
import { POST as creditPost } from "@/app/api/v1/customers/[externalId]/wallet/credit/route";

interface MockCustomer {
  id: string;
  developerId: string;
  externalId: string;
  email: string | null;
  name: string | null;
  createdAt: Date;
}

interface MockWallet {
  id: string;
  customerId: string;
  balance: Prisma.Decimal;
  currency: string;
  updatedAt: Date;
}

interface MockWalletTx {
  id: string;
  walletId: string;
  type: WalletTransactionType;
  amount: Prisma.Decimal;
  balanceAfter: Prisma.Decimal;
  referenceId: string | null;
  description: string | null;
  createdAt: Date;
}

const dbState = {
  customers: new Map<string, MockCustomer>(), // key: `${developerId}:${externalId}`
  wallets: new Map<string, MockWallet>(), // key: customerId
  transactions: [] as MockWalletTx[],
};

vi.mock("@/lib/db", async () => {
  const { createHash } = await import("crypto");
  const KEY_A_HASH = createHash("sha256")
    .update("aiu_live_deva1234567890123456789012345678")
    .digest("hex");
  const KEY_B_HASH = createHash("sha256")
    .update("aiu_live_devb1234567890123456789012345678")
    .digest("hex");

  return {
    prisma: {
      apiKey: {
        findUnique: vi.fn(async ({ where }: { where: { keyHash: string } }) => {
          if (where.keyHash === KEY_A_HASH) {
            return {
              id: "key_a",
              developerId: "dev_a",
              lastUsedAt: new Date(),
              revokedAt: null,
            };
          }
          if (where.keyHash === KEY_B_HASH) {
            return {
              id: "key_b",
              developerId: "dev_b",
              lastUsedAt: new Date(),
              revokedAt: null,
            };
          }
          return null;
        }),
        update: vi.fn(async () => ({})),
      },
      customer: {
        findUnique: vi.fn(
          async ({
            where,
            include,
          }: {
            where: {
              developerId_externalId: { developerId: string; externalId: string };
            };
            include?: { wallet?: boolean };
          }) => {
            const key = `${where.developerId_externalId.developerId}:${where.developerId_externalId.externalId}`;
            const cust = dbState.customers.get(key) ?? null;
            if (!cust) return null;
            if (include?.wallet) {
              return {
                ...cust,
                wallet: dbState.wallets.get(cust.id) ?? null,
              };
            }
            return cust;
          }
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              developerId: string;
              externalId: string;
              email: string | null;
              name: string | null;
              wallet: { create: { balance: Prisma.Decimal; currency: string } };
            };
          }) => {
            const id = `cust_${dbState.customers.size + 1}`;
            const cust: MockCustomer = {
              id,
              developerId: data.developerId,
              externalId: data.externalId,
              email: data.email,
              name: data.name,
              createdAt: new Date(),
            };
            dbState.customers.set(`${data.developerId}:${data.externalId}`, cust);

            const wallet: MockWallet = {
              id: `wallet_${dbState.wallets.size + 1}`,
              customerId: id,
              balance: new Prisma.Decimal(data.wallet.create.balance),
              currency: data.wallet.create.currency,
              updatedAt: new Date(),
            };
            dbState.wallets.set(id, wallet);
            return { ...cust, wallet };
          }
        ),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          customer: {
            findUnique: async ({
              where,
            }: {
              where: {
                developerId_externalId: {
                  developerId: string;
                  externalId: string;
                };
              };
            }) => {
              const key = `${where.developerId_externalId.developerId}:${where.developerId_externalId.externalId}`;
              return dbState.customers.get(key) ?? null;
            },
          },
          $queryRaw: async (_strings: TemplateStringsArray, customerId: string) => {
            const wallet = dbState.wallets.get(customerId);
            return wallet ? [wallet] : [];
          },
          walletTransaction: {
            findFirst: async ({
              where,
            }: {
              where: {
                walletId: string;
                type: WalletTransactionType;
                referenceId: string;
              };
            }) =>
              dbState.transactions.find(
                (t) =>
                  t.walletId === where.walletId &&
                  t.type === where.type &&
                  t.referenceId === where.referenceId
              ) ?? null,
            create: async ({
              data,
            }: {
              data: {
                walletId: string;
                type: WalletTransactionType;
                amount: Prisma.Decimal;
                balanceAfter: Prisma.Decimal;
                referenceId: string | null;
                description: string | null;
              };
            }) => {
              const txRecord: MockWalletTx = {
                id: `wtx_${dbState.transactions.length + 1}`,
                walletId: data.walletId,
                type: data.type,
                amount: new Prisma.Decimal(data.amount),
                balanceAfter: new Prisma.Decimal(data.balanceAfter),
                referenceId: data.referenceId,
                description: data.description,
                createdAt: new Date(),
              };
              dbState.transactions.push(txRecord);
              return txRecord;
            },
          },
          wallet: {
            update: async ({
              where,
              data,
            }: {
              where: { id: string };
              data: { balance: Prisma.Decimal };
            }) => {
              const wallet = Array.from(dbState.wallets.values()).find(
                (w) => w.id === where.id
              )!;
              wallet.balance = new Prisma.Decimal(data.balance);
              wallet.updatedAt = new Date();
              return wallet;
            },
          },
        };
        return fn(tx);
      }),
    },
  };
});

const KEY_A = "aiu_live_deva1234567890123456789012345678";
const KEY_B = "aiu_live_devb1234567890123456789012345678";

describe("Customers, Idempotent Credits (F6), and Cross-Tenant Isolation (F10)", () => {
  beforeEach(() => {
    dbState.customers.clear();
    dbState.wallets.clear();
    dbState.transactions = [];
  });

  it("creates a customer with a 0-balance wallet and retrieves it", async () => {
    const createReq = new Request("http://localhost:3000/api/v1/customers", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${KEY_A}`,
        "x-forwarded-for": "10.1.1.1",
      },
      body: JSON.stringify({
        externalId: "user_100",
        email: "user100@example.com",
        name: "User 100",
      }),
    });

    const createRes = await createCustomerPost(createReq);
    const created = await createRes.json();
    expect(createRes.status).toBe(201);
    expect(created.externalId).toBe("user_100");
    expect(created.wallet.balance).toBe("0.00000000");

    const getReq = new Request(
      "http://localhost:3000/api/v1/customers/user_100",
      {
        headers: {
          Authorization: `Bearer ${KEY_A}`,
          "x-forwarded-for": "10.1.1.2",
        },
      }
    );
    const getRes = await getCustomerGet(getReq, {
      params: { externalId: "user_100" },
    });
    expect(getRes.status).toBe(200);
  });

  it("credits wallet idempotently: same referenceId sent twice credits only once (F6)", async () => {
    await createCustomerPost(
      new Request("http://localhost:3000/api/v1/customers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${KEY_A}`,
          "x-forwarded-for": "10.1.2.1",
        },
        body: JSON.stringify({ externalId: "user_credit" }),
      })
    );

    const makeCreditReq = (ip: string) =>
      new Request(
        "http://localhost:3000/api/v1/customers/user_credit/wallet/credit",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${KEY_A}`,
            "x-forwarded-for": ip,
          },
          body: JSON.stringify({
            amount: "15.00",
            referenceId: "topup_ref_unique_1",
          }),
        }
      );

    const first = await creditPost(makeCreditReq("10.1.2.2"), {
      params: { externalId: "user_credit" },
    });
    const firstJson = await first.json();
    expect(first.status).toBe(200);
    expect(firstJson.balance).toBe("15.00000000");

    const second = await creditPost(makeCreditReq("10.1.2.3"), {
      params: { externalId: "user_credit" },
    });
    const secondJson = await second.json();
    expect(second.status).toBe(200);
    expect(secondJson.balance).toBe("15.00000000");
    expect(dbState.transactions).toHaveLength(1);
  });

  it("enforces tenant isolation: Developer B cannot read or credit Developer A's customer (F10)", async () => {
    await createCustomerPost(
      new Request("http://localhost:3000/api/v1/customers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${KEY_A}`,
          "x-forwarded-for": "10.1.3.1",
        },
        body: JSON.stringify({ externalId: "secret_cust_a" }),
      })
    );

    // Developer B tries to GET Developer A's customer
    const crossGet = await getCustomerGet(
      new Request("http://localhost:3000/api/v1/customers/secret_cust_a", {
        headers: {
          Authorization: `Bearer ${KEY_B}`,
          "x-forwarded-for": "10.1.3.2",
        },
      }),
      { params: { externalId: "secret_cust_a" } }
    );
    expect(crossGet.status).toBe(404);

    // Developer B tries to credit Developer A's customer
    const crossCredit = await creditPost(
      new Request(
        "http://localhost:3000/api/v1/customers/secret_cust_a/wallet/credit",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${KEY_B}`,
            "x-forwarded-for": "10.1.3.3",
          },
          body: JSON.stringify({ amount: "100.00" }),
        }
      ),
      { params: { externalId: "secret_cust_a" } }
    );
    expect(crossCredit.status).toBe(404);
    expect(dbState.transactions).toHaveLength(0);
  });
});
