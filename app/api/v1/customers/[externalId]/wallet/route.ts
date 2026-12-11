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
        wallet: {
          include: {
            transactions: {
              orderBy: { createdAt: "desc" },
              take: 20,
            },
          },
        },
      },
    });

    if (!customer || !customer.wallet) {
      throw new AppError(
        "wallet_not_found",
        `Wallet not found for customer "${externalId}".`,
        404
      );
    }

    return NextResponse.json({
      customerId: customer.externalId,
      walletId: customer.wallet.id,
      balance: new Prisma.Decimal(customer.wallet.balance).toFixed(8),
      currency: customer.wallet.currency,
      updatedAt: customer.wallet.updatedAt,
      transactions: customer.wallet.transactions.map((tx) => ({
        id: tx.id,
        type: tx.type,
        amount: new Prisma.Decimal(tx.amount).toFixed(8),
        balanceAfter: new Prisma.Decimal(tx.balanceAfter).toFixed(8),
        referenceId: tx.referenceId,
        description: tx.description,
        createdAt: tx.createdAt,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
