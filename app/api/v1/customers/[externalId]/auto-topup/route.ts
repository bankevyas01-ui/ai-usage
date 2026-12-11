import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authenticateApiKey } from "@/lib/auth";
import { corsPreflightResponse, withCors } from "@/lib/cors";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { decimalString, parseJsonBody } from "@/lib/validation";

const autoTopupSchema = z.object({
  enabled: z.boolean(),
  threshold: decimalString({ min: 0, max: 100_000, maxDecimals: 8 }),
  amount: decimalString({ min: 0, max: 100_000, maxDecimals: 2 }),
});

export async function OPTIONS(request: Request) {
  return corsPreflightResponse(request);
}

export async function PUT(
  request: Request,
  context: { params: { externalId: string } }
) {
  try {
    await checkRateLimit(`ip:${getClientIp(request)}`);
    const { developerId, apiKeyId } = await authenticateApiKey(request);
    await checkRateLimit(`key:${apiKeyId}`);

    const body = await parseJsonBody(request, autoTopupSchema);
    if (body.enabled && body.amount.lte(0)) {
      throw new AppError(
        "validation_error",
        "Auto top-up amount must be greater than 0 when enabled.",
        400
      );
    }

    const customer = await prisma.customer.findUnique({
      where: {
        developerId_externalId: {
          developerId,
          externalId: context.params.externalId,
        },
      },
      include: { wallet: true },
    });

    if (!customer || !customer.wallet) {
      throw new AppError(
        "wallet_not_found",
        `Wallet not found for customer "${context.params.externalId}".`,
        404
      );
    }

    const updated = await prisma.wallet.update({
      where: { id: customer.wallet.id },
      data: {
        autoTopupEnabled: body.enabled,
        autoTopupThreshold: body.threshold,
        autoTopupAmount: body.amount,
      },
    });

    return withCors(
      NextResponse.json({
        customerId: customer.externalId,
        autoTopupEnabled: updated.autoTopupEnabled,
        autoTopupThreshold: new Prisma.Decimal(
          updated.autoTopupThreshold
        ).toFixed(8),
        autoTopupAmount: new Prisma.Decimal(updated.autoTopupAmount).toFixed(2),
      }),
      request
    );
  } catch (err) {
    return withCors(handleApiError(err), request);
  }
}
