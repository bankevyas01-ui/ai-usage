import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";
import { verifyPortalToken } from "@/lib/portal-token";
import { createTopupCheckoutSession } from "@/lib/stripe";
import { decimalString, parseJsonBody } from "@/lib/validation";

const portalTopupSchema = z.object({
  amount: decimalString({ exclusiveMin: 0, max: 100_000, maxDecimals: 2 }),
  successUrl: z.string().url(),
  cancelUrl: z.string().url(),
});

const portalAutoTopupSchema = z.object({
  enabled: z.boolean(),
  threshold: decimalString({ min: 0, max: 100_000, maxDecimals: 8 }),
  amount: decimalString({ min: 0, max: 100_000, maxDecimals: 2 }),
});

export async function POST(
  request: Request,
  context: { params: { token: string } }
) {
  try {
    const verified = verifyPortalToken(context.params.token);
    if (!verified) {
      throw new AppError("unauthorized", "Invalid portal token.", 401);
    }

    const body = await parseJsonBody(request, portalTopupSchema);
    const session = await createTopupCheckoutSession({
      developerId: verified.developerId,
      externalCustomerId: verified.externalId,
      amount: body.amount,
      currency: "USD",
      successUrl: body.successUrl,
      cancelUrl: body.cancelUrl,
    });

    return NextResponse.json(session, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(
  request: Request,
  context: { params: { token: string } }
) {
  try {
    const verified = verifyPortalToken(context.params.token);
    if (!verified) {
      throw new AppError("unauthorized", "Invalid portal token.", 401);
    }

    const body = await parseJsonBody(request, portalAutoTopupSchema);
    const customer = await prisma.customer.findUnique({
      where: {
        developerId_externalId: {
          developerId: verified.developerId,
          externalId: verified.externalId,
        },
      },
      include: { wallet: true },
    });

    if (!customer || !customer.wallet) {
      throw new AppError("wallet_not_found", "Customer wallet not found.", 404);
    }

    const updated = await prisma.wallet.update({
      where: { id: customer.wallet.id },
      data: {
        autoTopupEnabled: body.enabled,
        autoTopupThreshold: body.threshold,
        autoTopupAmount: body.amount,
      },
    });

    return NextResponse.json({
      autoTopupEnabled: updated.autoTopupEnabled,
      autoTopupThreshold: new Prisma.Decimal(
        updated.autoTopupThreshold
      ).toFixed(2),
      autoTopupAmount: new Prisma.Decimal(updated.autoTopupAmount).toFixed(2),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
