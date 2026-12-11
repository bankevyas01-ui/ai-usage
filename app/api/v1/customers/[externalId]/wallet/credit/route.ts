import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authenticateApiKey } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { parseJsonBody, decimalString } from "@/lib/validation";
import { creditWallet } from "@/lib/wallet";

const creditSchema = z.object({
  amount: decimalString({ exclusiveMin: 0, max: 1_000_000, maxDecimals: 8 }),
  referenceId: z.string().trim().min(1).max(128).optional(),
  description: z.string().trim().max(256).optional(),
});

export async function POST(
  request: Request,
  context: { params: { externalId: string } }
) {
  try {
    checkRateLimit(`ip:${getClientIp(request)}`);
    const { developerId, apiKeyId } = await authenticateApiKey(request);
    checkRateLimit(`key:${apiKeyId}`);
    const { externalId } = context.params;
    const body = await parseJsonBody(request, creditSchema);

    const result = await creditWallet({
      developerId,
      externalCustomerId: externalId,
      amount: body.amount,
      referenceId: body.referenceId,
      description: body.description,
    });

    return NextResponse.json({
      customerId: externalId,
      walletId: result.wallet.id,
      balance: new Prisma.Decimal(result.wallet.balance).toFixed(8),
      currency: result.wallet.currency,
      transaction: {
        id: result.transaction.id,
        type: result.transaction.type,
        amount: new Prisma.Decimal(result.transaction.amount).toFixed(8),
        balanceAfter: new Prisma.Decimal(result.transaction.balanceAfter).toFixed(8),
        referenceId: result.transaction.referenceId,
        description: result.transaction.description,
        createdAt: result.transaction.createdAt,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
