import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { AppError } from "./errors";

export interface PricingRates {
  inputPricePer1K: Prisma.Decimal | string;
  outputPricePer1K: Prisma.Decimal | string;
}

export function computeCostFromRates(
  inputTokens: number,
  outputTokens: number,
  rates: PricingRates
): Prisma.Decimal {
  if (inputTokens < 0 || outputTokens < 0) {
    throw new AppError(
      "invalid_tokens",
      "Token counts must be non-negative integers.",
      400
    );
  }

  const inputPrice = new Prisma.Decimal(rates.inputPricePer1K);
  const outputPrice = new Prisma.Decimal(rates.outputPricePer1K);

  const inputCost = new Prisma.Decimal(inputTokens)
    .div(1000)
    .mul(inputPrice);
  const outputCost = new Prisma.Decimal(outputTokens)
    .div(1000)
    .mul(outputPrice);

  return inputCost
    .plus(outputCost)
    .toDecimalPlaces(8, Prisma.Decimal.ROUND_HALF_UP);
}

export async function calculateCost(
  provider: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
  developerId?: string
): Promise<Prisma.Decimal> {
  const pricing = developerId
    ? await prisma.modelPricing.findUnique({
        where: {
          developerId_provider_model: {
            developerId,
            provider,
            model,
          },
        },
      })
    : await prisma.modelPricing.findFirst({
        where: { provider, model },
      });

  if (!pricing) {
    throw new AppError(
      "pricing_not_found",
      `No pricing configured for provider "${provider}" and model "${model}".`,
      400,
      { provider, model }
    );
  }

  return computeCostFromRates(inputTokens, outputTokens, {
    inputPricePer1K: pricing.inputPricePer1K,
    outputPricePer1K: pricing.outputPricePer1K,
  });
}
