import { Prisma, WalletTransactionType } from "@prisma/client";
import { prisma } from "./db";
import { AppError } from "./errors";

export interface RecordUsageParams {
  eventId: string;
  developerId: string;
  externalCustomerId: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cost: Prisma.Decimal;
  metadata: Prisma.InputJsonValue;
}

export interface RecordUsageResult {
  eventId: string;
  cost: string;
  remainingBalance: string;
  idempotentReplay: boolean;
}

interface LockedWalletRow {
  id: string;
  balance: Prisma.Decimal | string;
  currency: string;
}

export async function recordUsageAndDeduct(
  params: RecordUsageParams
): Promise<RecordUsageResult> {
  const {
    eventId,
    developerId,
    externalCustomerId,
    provider,
    model,
    inputTokens,
    outputTokens,
    cost,
    metadata,
  } = params;

  return prisma.$transaction(async (tx) => {
    // 1. Idempotency check
    const existingEvent = await tx.usageEvent.findUnique({
      where: { eventId },
      include: {
        customer: {
          include: {
            wallet: true,
          },
        },
      },
    });

    if (existingEvent) {
      if (existingEvent.developerId !== developerId) {
        throw new AppError(
          "event_id_conflict",
          "This eventId belongs to another developer.",
          409
        );
      }
      const remainingBalance = existingEvent.customer.wallet
        ? new Prisma.Decimal(existingEvent.customer.wallet.balance).toFixed(8)
        : "0.00000000";

      return {
        eventId: existingEvent.eventId,
        cost: new Prisma.Decimal(existingEvent.cost).toFixed(8),
        remainingBalance,
        idempotentReplay: true,
      };
    }

    // 2. Lookup customer scoped to developer
    const customer = await tx.customer.findUnique({
      where: {
        developerId_externalId: {
          developerId,
          externalId: externalCustomerId,
        },
      },
      select: { id: true },
    });

    if (!customer) {
      throw new AppError(
        "customer_not_found",
        `Customer "${externalCustomerId}" not found.`,
        404
      );
    }

    // 3. Lock the wallet row (SELECT ... FOR UPDATE)
    const lockedWallets = await tx.$queryRaw<LockedWalletRow[]>`
      SELECT "id", "balance", "currency"
      FROM "Wallet"
      WHERE "customerId" = ${customer.id}
      FOR UPDATE
    `;

    if (lockedWallets.length === 0) {
      throw new AppError(
        "wallet_not_found",
        `Wallet not found for customer "${externalCustomerId}".`,
        404
      );
    }

    const wallet = lockedWallets[0];
    const currentBalance = new Prisma.Decimal(wallet.balance);

    // 4. Check sufficient balance
    if (currentBalance.lt(cost)) {
      throw new AppError(
        "insufficient_credits",
        "Insufficient credits in customer wallet.",
        402,
        {
          balance: currentBalance.toFixed(8),
          required: cost.toFixed(8),
        }
      );
    }

    // 5. Insert UsageEvent
    const totalTokens = inputTokens + outputTokens;
    await tx.usageEvent.create({
      data: {
        eventId,
        developerId,
        customerId: customer.id,
        provider,
        model,
        inputTokens,
        outputTokens,
        totalTokens,
        cost,
        metadata,
      },
    });

    // 6. Deduct from wallet
    const newBalance = currentBalance.minus(cost);
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: newBalance },
    });

    // 7. Insert immutable WalletTransaction
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.USAGE,
        amount: cost.negated(),
        balanceAfter: newBalance,
        referenceId: eventId,
        description: `${provider}/${model} (${inputTokens} in, ${outputTokens} out)`,
      },
    });

    return {
      eventId,
      cost: cost.toFixed(8),
      remainingBalance: newBalance.toFixed(8),
      idempotentReplay: false,
    };
  });
}

export interface CreditWalletParams {
  developerId: string;
  externalCustomerId: string;
  amount: Prisma.Decimal;
  referenceId?: string;
  description?: string;
}

export async function creditWallet(params: CreditWalletParams) {
  const { developerId, externalCustomerId, amount, referenceId, description } =
    params;

  if (amount.lte(0)) {
    throw new AppError(
      "invalid_amount",
      "Credit amount must be greater than zero.",
      400
    );
  }

  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findUnique({
      where: {
        developerId_externalId: {
          developerId,
          externalId: externalCustomerId,
        },
      },
      select: { id: true },
    });

    if (!customer) {
      throw new AppError(
        "customer_not_found",
        `Customer "${externalCustomerId}" not found.`,
        404
      );
    }

    const lockedWallets = await tx.$queryRaw<LockedWalletRow[]>`
      SELECT "id", "balance", "currency"
      FROM "Wallet"
      WHERE "customerId" = ${customer.id}
      FOR UPDATE
    `;

    if (lockedWallets.length === 0) {
      throw new AppError(
        "wallet_not_found",
        `Wallet not found for customer "${externalCustomerId}".`,
        404
      );
    }

    const wallet = lockedWallets[0];
    const currentBalance = new Prisma.Decimal(wallet.balance);
    const newBalance = currentBalance.plus(amount);

    const updatedWallet = await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: newBalance },
    });

    const transaction = await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.TOPUP,
        amount,
        balanceAfter: newBalance,
        referenceId: referenceId ?? null,
        description: description ?? "Manual credit top-up",
      },
    });

    return {
      wallet: updatedWallet,
      transaction,
    };
  });
}
