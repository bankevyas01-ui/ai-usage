import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { computeCostFromRates, calculateCost } from "@/lib/pricing";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

vi.mock("@/lib/db", () => ({
  prisma: {
    modelPricing: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

describe("Pricing & calculateCost", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes exact Decimal cost without floating-point drift", () => {
    // 1200 input @ $0.0025/1K = $0.0030
    // 350 output @ $0.0100/1K = $0.0035
    // Total = $0.0065
    const cost = computeCostFromRates(1200, 350, {
      inputPricePer1K: "0.0025",
      outputPricePer1K: "0.0100",
    });

    expect(cost).toBeInstanceOf(Prisma.Decimal);
    expect(cost.toFixed(8)).toBe("0.00650000");
  });

  it("returns 0 when both inputTokens and outputTokens are 0", () => {
    const cost = computeCostFromRates(0, 0, {
      inputPricePer1K: "0.0030",
      outputPricePer1K: "0.0150",
    });
    expect(cost.eq(0)).toBe(true);
  });

  it("throws AppError on negative token counts", () => {
    expect(() =>
      computeCostFromRates(-10, 50, {
        inputPricePer1K: "0.0025",
        outputPricePer1K: "0.0100",
      })
    ).toThrowError(AppError);
  });

  it("handles tiny token counts and rounds to 8 decimal places (ROUND_HALF_UP)", () => {
    // 1 input token @ $0.00015/1K = $0.00000015 (exact at 8 decimals)
    const tinyExact = computeCostFromRates(1, 0, {
      inputPricePer1K: "0.00015",
      outputPricePer1K: "0.0006",
    });
    expect(tinyExact.toFixed(8)).toBe("0.00000015");

    // 1 input token @ $0.000005/1K = $0.000000005 -> rounds half-up to $0.00000001
    const halfUp = computeCostFromRates(1, 0, {
      inputPricePer1K: "0.000005",
      outputPricePer1K: "0",
    });
    expect(halfUp.toFixed(8)).toBe("0.00000001");

    // 1 input token @ $0.000004/1K = $0.000000004 -> rounds to $0.00000000
    const roundDown = computeCostFromRates(1, 0, {
      inputPricePer1K: "0.000004",
      outputPricePer1K: "0",
    });
    expect(roundDown.toFixed(8)).toBe("0.00000000");
  });

  it("looks up developer pricing and calculates cost", async () => {
    vi.mocked(prisma.modelPricing.findUnique).mockResolvedValue({
      id: "price_1",
      developerId: "dev_1",
      provider: "openai",
      model: "gpt-4o",
      inputPricePer1K: new Prisma.Decimal("0.0025"),
      outputPricePer1K: new Prisma.Decimal("0.0100"),
      currency: "USD",
      createdAt: new Date(),
    });

    const cost = await calculateCost("openai", "gpt-4o", 1000, 2000, "dev_1");
    expect(cost.toFixed(4)).toBe("0.0225");
  });

  it("throws a clear 400 error when model pricing is not found", async () => {
    vi.mocked(prisma.modelPricing.findFirst).mockResolvedValue(null);

    await expect(
      calculateCost("openai", "unknown-model", 100, 100)
    ).rejects.toMatchObject({
      code: "pricing_not_found",
      status: 400,
    });
  });
});
