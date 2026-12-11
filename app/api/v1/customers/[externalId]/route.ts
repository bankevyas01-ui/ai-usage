import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { authenticateApiKey } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export async function GET(
  request: Request,
  context: { params: { externalId: string } }
) {
  try {
    checkRateLimit(`ip:${getClientIp(request)}`);
    const { developerId, apiKeyId } = await authenticateApiKey(request);
    checkRateLimit(`key:${apiKeyId}`);
    const { externalId } = context.params;

    const customer = await prisma.customer.findUnique({
      where: {
        developerId_externalId: {
          developerId,
          externalId,
        },
      },
      include: {
        wallet: true,
      },
    });

    if (!customer) {
      throw new AppError(
        "customer_not_found",
        `Customer "${externalId}" not found.`,
        404
      );
    }

    return NextResponse.json({
      id: customer.id,
      externalId: customer.externalId,
      email: customer.email,
      name: customer.name,
      createdAt: customer.createdAt,
      wallet: customer.wallet
        ? {
            id: customer.wallet.id,
            balance: new Prisma.Decimal(customer.wallet.balance).toFixed(8),
            currency: customer.wallet.currency,
            updatedAt: customer.wallet.updatedAt,
          }
        : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
