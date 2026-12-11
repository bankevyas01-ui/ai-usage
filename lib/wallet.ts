import {
  PaymentStatus,
  PaymentType,
  Prisma,
  WalletTransactionType,
} from "@prisma/client";
import { prisma } from "./db";
import { AppError } from "./errors";
import { sendLowBalanceAlert, sendPaymentFailedEmail } from "./email";
import { logger } from "./logger";
import { triggerAutoTopupIfNeeded } from "./stripe";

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

function isUniqueConstraintError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return err.code === "P2002";
  }
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

async function buildReplayUsageResult(
  tx: Pick<Prisma.TransactionClient, "usageEvent" | "walletTransaction">,
  eventId: string,
  developerId: string
): Promise<RecordUsageResult | null> {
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

  if (!existingEvent) {
    return null;
  }

  if (existingEvent.developerId !== developerId) {
    throw new AppError(
      "event_id_conflict",
      "This eventId belongs to another developer.",
      409
    );
  }

  const walletId = existingEvent.customer.wallet?.id;
  const originalTx = walletId
    ? await tx.walletTransaction.findFirst({
        where: {
          walletId,
          type: WalletTransactionType.USAGE,
          referenceId: existingEvent.eventId,
        },
        select: { balanceAfter: true },
      })
    : null;

  const remainingBalance = originalTx
    ? new Prisma.Decimal(originalTx.balanceAfter).toFixed(8)
    : existingEvent.customer.wallet
      ? new Prisma.Decimal(existingEvent.customer.wallet.balance).toFixed(8)
      : "0.00000000";

  return {
    eventId: existingEvent.eventId,
    cost: new Prisma.Decimal(existingEvent.cost).toFixed(8),
    remainingBalance,
    idempotentReplay: true,
  };
}

async function handlePostDeductionSideEffects(params: {
  customerId: string;
  developerId: string;
  externalCustomerId: string;
  walletId: string;
  newBalance: Prisma.Decimal;
  currency: string;
}): Promise<void> {
  try {
    const developer = await prisma.developer.findUnique({
      where: { id: params.developerId },
      include: { alertSettings: true },
    });

    if (developer) {
      const threshold = developer.alertSettings
        ? new Prisma.Decimal(developer.alertSettings.alertThreshold)
        : new Prisma.Decimal("5");
      const recipient =
        developer.alertSettings?.lowBalanceEmail ?? developer.email;

      if (params.newBalance.lt(threshold)) {
        const claimedAlert = await prisma.wallet.updateMany({
          where: {
            id: params.walletId,
            lowBalanceAlertSent: false,
          },
          data: { lowBalanceAlertSent: true },
        });

        if (claimedAlert.count > 0) {
          await sendLowBalanceAlert({
            to: recipient,
            customerExternalId: params.externalCustomerId,
            balance: params.newBalance.toFixed(4),
            threshold: threshold.toFixed(4),
            currency: params.currency,
          });
        }
      }
    }

    await triggerAutoTopupIfNeeded(params.customerId);
  } catch (err) {
    logger.error("Post-deduction side effect failed", {
      customerId: params.customerId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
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

  let sideEffectContext: {
    customerId: string;
    walletId: string;
    newBalance: Prisma.Decimal;
    currency: string;
  } | null = null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Idempotency check (returns historical balanceAfter)
      const replay = await buildReplayUsageResult(tx, eventId, developerId);
      if (replay) {
        return replay;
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

      sideEffectContext = {
        customerId: customer.id,
        walletId: wallet.id,
        newBalance,
        currency: wallet.currency,
      };

      return {
        eventId,
        cost: cost.toFixed(8),
        remainingBalance: newBalance.toFixed(8),
        idempotentReplay: false,
      };
    });

    if (!result.idempotentReplay && sideEffectContext) {
      const ctx = sideEffectContext as {
        customerId: string;
        walletId: string;
        newBalance: Prisma.Decimal;
        currency: string;
      };
      // Trigger low balance alert and auto top-up asynchronously
      void handlePostDeductionSideEffects({
        customerId: ctx.customerId,
        developerId,
        externalCustomerId,
        walletId: ctx.walletId,
        newBalance: ctx.newBalance,
        currency: ctx.currency,
      });
    }

    return result;
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      const replay = await buildReplayUsageResult(prisma, eventId, developerId);
      if (replay) {
        return replay;
      }
    }
    throw err;
  }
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

  try {
    return await prisma.$transaction(async (tx) => {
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

      if (referenceId) {
        const existingTx = await tx.walletTransaction.findFirst({
          where: {
            walletId: wallet.id,
            type: WalletTransactionType.TOPUP,
            referenceId,
          },
        });
        if (existingTx) {
          return {
            wallet: {
              id: wallet.id,
              balance: existingTx.balanceAfter,
              currency: wallet.currency,
            },
            transaction: existingTx,
            idempotentReplay: true,
          };
        }
      }

      const currentBalance = new Prisma.Decimal(wallet.balance);
      const newBalance = currentBalance.plus(amount);

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: newBalance,
          lowBalanceAlertSent: false,
        },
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
        idempotentReplay: false,
      };
    });
  } catch (err) {
    if (referenceId && isUniqueConstraintError(err)) {
      const customer = await prisma.customer.findUnique({
        where: {
          developerId_externalId: {
            developerId,
            externalId: externalCustomerId,
          },
        },
        include: { wallet: true },
      });
      if (customer?.wallet) {
        const existingTx = await prisma.walletTransaction.findFirst({
          where: {
            walletId: customer.wallet.id,
            type: WalletTransactionType.TOPUP,
            referenceId,
          },
        });
        if (existingTx) {
          return {
            wallet: {
              id: customer.wallet.id,
              balance: existingTx.balanceAfter,
              currency: customer.wallet.currency,
            },
            transaction: existingTx,
            idempotentReplay: true,
          };
        }
      }
    }
    throw err;
  }
}

export async function applyStripeWebhookSuccess(params: {
  stripeEventId: string;
  eventType: string;
  paymentId?: string;
  stripeCheckoutSessionId?: string;
  stripePaymentIntentId?: string;
  customerId?: string;
  amount?: Prisma.Decimal;
  currency?: string;
  paymentType?: PaymentType;
}) {
  return prisma.$transaction(async (tx) => {
    const alreadyProcessed = await tx.processedWebhookEvent.findUnique({
      where: { stripeEventId: params.stripeEventId },
    });
    if (alreadyProcessed) {
      return { alreadyProcessed: true };
    }

    let payment = params.paymentId
      ? await tx.payment.findUnique({ where: { id: params.paymentId } })
      : null;

    if (!payment && params.stripePaymentIntentId) {
      payment = await tx.payment.findUnique({
        where: { stripePaymentIntentId: params.stripePaymentIntentId },
      });
    }

    if (!payment && params.stripeCheckoutSessionId) {
      payment = await tx.payment.findUnique({
        where: { stripeCheckoutSessionId: params.stripeCheckoutSessionId },
      });
    }

    if (!payment && params.customerId && params.amount) {
      payment = await tx.payment.create({
        data: {
          customerId: params.customerId,
          stripePaymentIntentId: params.stripePaymentIntentId ?? null,
          stripeCheckoutSessionId: params.stripeCheckoutSessionId ?? null,
          amount: params.amount,
          currency: (params.currency ?? "USD").toUpperCase(),
          status: PaymentStatus.PENDING,
          type: params.paymentType ?? PaymentType.MANUAL_TOPUP,
        },
      });
    }

    if (!payment) {
      await tx.processedWebhookEvent.create({
        data: {
          stripeEventId: params.stripeEventId,
          type: params.eventType,
        },
      });
      return { alreadyProcessed: false, paymentFound: false };
    }

    if (payment.status === PaymentStatus.SUCCEEDED) {
      await tx.processedWebhookEvent.create({
        data: {
          stripeEventId: params.stripeEventId,
          type: params.eventType,
        },
      });
      return { alreadyProcessed: false, alreadyCredited: true };
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.SUCCEEDED,
        stripePaymentIntentId:
          params.stripePaymentIntentId ?? payment.stripePaymentIntentId,
      },
    });

    const lockedWallets = await tx.$queryRaw<LockedWalletRow[]>`
      SELECT "id", "balance", "currency"
      FROM "Wallet"
      WHERE "customerId" = ${payment.customerId}
      FOR UPDATE
    `;

    if (lockedWallets.length === 0) {
      throw new AppError("wallet_not_found", "Customer wallet not found.", 404);
    }

    const wallet = lockedWallets[0];
    const currentBalance = new Prisma.Decimal(wallet.balance);
    const creditAmount = new Prisma.Decimal(payment.amount);
    const newBalance = currentBalance.plus(creditAmount);

    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        balance: newBalance,
        lowBalanceAlertSent: false,
      },
    });

    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.TOPUP,
        amount: creditAmount,
        balanceAfter: newBalance,
        referenceId: payment.id,
        description:
          payment.type === PaymentType.AUTO_TOPUP
            ? "Stripe auto top-up"
            : "Stripe checkout top-up",
      },
    });

    await tx.processedWebhookEvent.create({
      data: {
        stripeEventId: params.stripeEventId,
        type: params.eventType,
      },
    });

    return {
      alreadyProcessed: false,
      credited: true,
      newBalance: newBalance.toFixed(8),
    };
  });
}

export async function applyStripeWebhookFailure(params: {
  stripeEventId: string;
  eventType: string;
  paymentId?: string;
  stripePaymentIntentId?: string;
  reason?: string;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const alreadyProcessed = await tx.processedWebhookEvent.findUnique({
      where: { stripeEventId: params.stripeEventId },
    });
    if (alreadyProcessed) {
      return { alreadyProcessed: true, notify: null };
    }

    let payment = params.paymentId
      ? await tx.payment.findUnique({ where: { id: params.paymentId } })
      : null;

    if (!payment && params.stripePaymentIntentId) {
      payment = await tx.payment.findUnique({
        where: { stripePaymentIntentId: params.stripePaymentIntentId },
      });
    }

    let notify: {
      to: string;
      customerExternalId: string;
      amount: string;
      currency: string;
    } | null = null;

    if (payment) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.FAILED },
      });

      if (payment.type === PaymentType.AUTO_TOPUP) {
        await tx.wallet.updateMany({
          where: { customerId: payment.customerId },
          data: { autoTopupEnabled: false },
        });
      }

      const customer = await tx.customer.findUnique({
        where: { id: payment.customerId },
        include: {
          developer: {
            include: { alertSettings: true },
          },
        },
      });

      if (customer) {
        notify = {
          to:
            customer.email ??
            customer.developer.alertSettings?.lowBalanceEmail ??
            customer.developer.email,
          customerExternalId: customer.externalId,
          amount: new Prisma.Decimal(payment.amount).toFixed(2),
          currency: payment.currency,
        };
      }
    }

    await tx.processedWebhookEvent.create({
      data: {
        stripeEventId: params.stripeEventId,
        type: params.eventType,
      },
    });

    return { alreadyProcessed: false, notify };
  });

  if (result.notify) {
    await sendPaymentFailedEmail({
      ...result.notify,
      reason: params.reason,
    });
  }

  return result;
}
