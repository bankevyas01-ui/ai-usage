import { describe, it, expect, vi } from "vitest";
import { decimalString } from "@/lib/validation";
import { POST as creditPost } from "@/app/api/v1/customers/[externalId]/wallet/credit/route";

vi.mock("@/lib/db", async () => {
  const { createHash } = await import("crypto");
  const KEY_HASH = createHash("sha256")
    .update("aiu_live_validationkey12345678901234567890")
    .digest("hex");

  return {
    prisma: {
      apiKey: {
        findUnique: vi.fn(async ({ where }: { where: { keyHash: string } }) =>
          where.keyHash === KEY_HASH
            ? {
                id: "key_val",
                developerId: "dev_val",
                lastUsedAt: new Date(),
                revokedAt: null,
              }
            : null
        ),
        update: vi.fn(async () => ({})),
      },
    },
  };
});

describe("decimalString & credit endpoint validation (F1)", () => {
  const schema = decimalString({
    exclusiveMin: 0,
    max: 1_000_000,
    maxDecimals: 8,
  });

  const invalidInputs: unknown[] = [
    "abc",
    "NaN",
    "Infinity",
    "-5",
    "0",
    "1e999",
    "1e5",
    "",
    null,
    "1".repeat(80),
    NaN,
    Infinity,
    "10.123456789",
    "1000001",
  ];

  it.each(invalidInputs)("rejects invalid decimal input: %p", (bad) => {
    const result = schema.safeParse(bad);
    expect(result.success).toBe(false);
  });

  it("accepts valid plain decimal strings and numbers", () => {
    expect(schema.parse("25.50").toFixed(2)).toBe("25.50");
    expect(schema.parse(10).toFixed(2)).toBe("10.00");
    expect(schema.parse("0.00000001").toFixed(8)).toBe("0.00000001");
  });

  it("returns 400 validation_error (never 500) on POST /wallet/credit with malformed amounts", async () => {
    const badPayloads = ["abc", "NaN", "Infinity", "-5", "1e999", "", null, "9".repeat(80)];

    for (let i = 0; i < badPayloads.length; i++) {
      const req = new Request(
        "http://localhost:3000/api/v1/customers/cust_1/wallet/credit",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer aiu_live_validationkey12345678901234567890",
            "x-forwarded-for": `192.168.1.${i + 1}`,
          },
          body: JSON.stringify({ amount: badPayloads[i] }),
        }
      );

      const res = await creditPost(req, { params: { externalId: "cust_1" } });
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error).toBe("validation_error");
    }
  });
});
