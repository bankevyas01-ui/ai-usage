import Stripe from "stripe";
import { PaymentStatus, PaymentType, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { AppError } from "./errors";
import { logger } from "./logger";
import { sendPaymentFailedEmail } from "./email";

let stripeClient: Stripe | null = null;

export function getStripe(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new AppError(
      "stripe_not_configured",
      "STRIPE_SECRET_KEY is not configured.",
      500
    );
  }
  if (!stripeClient) {
    stripeClient = new Stripe(secretKey, {
      typescript: true,
    });
  }
  return stripeClient;
}

const AUTO_TOPUP_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const MAX_AUTO_TOPUPS_PER_DAY = Number(
  process.env.MAX_AUTO_TOPUPS_PER_DAY ?? "3"
);

export function getTopupLimits(): { min: Prisma.Decimal; max: Prisma.Decimal } {
  const min = new Prisma.Decimal(process.env.TOPUP_MIN_AMOUNT ?? "5");
  const max = new Prisma.Decimal(process.env.TOPUP_MAX_AMOUNT ?? "10000");
  return { min, max };
}

export async function ensureStripeCustomer(
  customerId: string
): Promise<string> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      externalId: true,
      email: true,
      name: true,
      developerId: true,
      stripeCustomerId: true,
    },
  });

  if (!customer) {
    throw new AppError("customer_not_found", "Customer not found.", 404);
  }

  if (customer.stripeCustomerId) {
    return customer.stripeCustomerId;
  }

  const stripe = getStripe();
  const created = await stripe.customers.create({
    email: customer.email ?? undefined,
    name: customer.name ?? customer.externalId,
    metadata: {
      customerId: customer.id,
      externalId: customer.externalId,
      developerId: customer.developerId,
    },
  });

  await prisma.customer.update({
    where: { id: customer.id },
    data: { stripeCustomerId: created.id },
  });

  return created.id;
}

export async function createTopupCheckoutSession(params: {
  developerId: string;
  externalCustomerId: string;
  amount: Prisma.Decimal;
  currency: string;
  successUrl: string;
  cancelUrl: string;
}) {
  const {
    developerId,
    externalCustomerId,
    amount,
    currency,
    successUrl,
    cancelUrl,
  } = params;

  const { min, max } = getTopupLimits();
  if (amount.lt(min) || amount.gt(max)) {
    throw new AppError(
      "invalid_topup_amount",
      `Top-up amount must be between ${min.toString()} and ${max.toString()} ${currency}.`,
      400
    );
  }

  const customer = await prisma.customer.findUnique({
    where: {
      developerId_externalId: {
        developerId,
        externalId: externalCustomerId,
      },
    },
    select: { id: true, externalId: true },
  });

  if (!customer) {
    throw new AppError(
      "customer_not_found",
      `Customer "${externalCustomerId}" not found.`,
      404
    );
  }

  const stripeCustomerId = await ensureStripeCustomer(customer.id);
  const amountCents = amount.mul(100).toDecimalPlaces(0).toNumber();
  const normalizedCurrency = currency.toLowerCase();

  const payment = await prisma.payment.create({
    data: {
      customerId: customer.id,
      amount,
      currency: currency.toUpperCase(),
      status: PaymentStatus.PENDING,
      type: PaymentType.MANUAL_TOPUP,
    },
  });

  const stripe = getStripe();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: stripeCustomerId,
    line_items: [
      {
        price_data: {
          currency: normalizedCurrency,
          unit_amount: amountCents,
          product_data: {
            name: `AIUsage Wallet Top-Up (${customer.externalId})`,
          },
        },
        quantity: 1,
      },
    ],
    payment_intent_data: {
      setup_future_usage: "off_session",
      metadata: {
        paymentId: payment.id,
        customerId: customer.id,
        developerId,
        type: PaymentType.MANUAL_TOPUP,
      },
    },
    metadata: {
      paymentId: payment.id,
      customerId: customer.id,
      developerId,
      type: PaymentType.MANUAL_TOPUP,
    },
    success_url: successUrl,
    cancel_url: cancelUrl,
  });

  await prisma.payment.update({
    where: { id: payment.id },
    data: { stripeCheckoutSessionId: session.id },
  });

  return {
    paymentId: payment.id,
    sessionId: session.id,
    checkoutUrl: session.url,
  };
}

export async function triggerAutoTopupIfNeeded(
  customerId: string
): Promise<void> {
  const wallet = await prisma.wallet.findUnique({
    where: { customerId },
    include: {
      customer: {
        include: {
          developer: {
            include: { alertSettings: true },
          },
        },
      },
    },
  });

  if (!wallet || !wallet.autoTopupEnabled) return;

  const balance = new Prisma.Decimal(wallet.balance);
  const threshold = new Prisma.Decimal(wallet.autoTopupThreshold);
  const amount = new Prisma.Decimal(wallet.autoTopupAmount);

  if (balance.gte(threshold) || amount.lte(0)) return;
  if (!wallet.customer.stripeCustomerId) {
    logger.warn("Auto top-up skipped: customer has no stripeCustomerId", {
      customerId,
    });
    return;
  }

  // Daily cap check
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentAutoTopups = await prisma.payment.count({
    where: {
      customerId,
      type: PaymentType.AUTO_TOPUP,
      createdAt: { gte: oneDayAgo },
    },
  });

  if (recentAutoTopups >= MAX_AUTO_TOPUPS_PER_DAY) {
    logger.warn("Auto top-up skipped: daily limit reached", {
      customerId,
      recentAutoTopups,
    });
    return;
  }

  // Atomic cooldown claim to prevent concurrent auto top-up loops
  const now = new Date();
  const cooldownCutoff = new Date(now.getTime() - AUTO_TOPUP_COOLDOWN_MS);
  const claimed = await prisma.wallet.updateMany({
    where: {
      id: wallet.id,
      autoTopupEnabled: true,
      OR: [
        { lastAutoTopupAt: null },
        { lastAutoTopupAt: { lt: cooldownCutoff } },
      ],
    },
    data: { lastAutoTopupAt: now },
  });

  if (claimed.count === 0) {
    return;
  }

  const stripe = getStripe();
  const methods = await stripe.paymentMethods.list({
    customer: wallet.customer.stripeCustomerId,
    type: "card",
    limit: 1,
  });

  const paymentMethodId = methods.data[0]?.id;
  if (!paymentMethodId) {
    logger.warn("Auto top-up skipped: no saved card payment method", {
      customerId,
    });
    return;
  }

  const payment = await prisma.payment.create({
    data: {
      customerId,
      amount,
      currency: wallet.currency,
      status: PaymentStatus.PENDING,
      type: PaymentType.AUTO_TOPUP,
    },
  });

  const windowBucket = Math.floor(now.getTime() / AUTO_TOPUP_COOLDOWN_MS);
  const idempotencyKey = `autotopup:${wallet.id}:${windowBucket}`;
  const amountCents = amount.mul(100).toDecimalPlaces(0).toNumber();

  try {
    const intent = await stripe.paymentIntents.create(
      {
        amount: amountCents,
        currency: wallet.currency.toLowerCase(),
        customer: wallet.customer.stripeCustomerId,
        payment_method: paymentMethodId,
        off_session: true,
        confirm: true,
        metadata: {
          paymentId: payment.id,
          customerId,
          developerId: wallet.customer.developerId,
          type: PaymentType.AUTO_TOPUP,
        },
      },
      { idempotencyKey }
    );

    await prisma.payment.update({
      where: { id: payment.id },
      data: { stripePaymentIntentId: intent.id },
    });

    logger.info("Auto top-up PaymentIntent initiated", {
      customerId,
      paymentId: payment.id,
      paymentIntentId: intent.id,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Off-session charge failed";
    logger.error("Auto top-up charge failed; disabling auto top-up", {
      customerId,
      paymentId: payment.id,
      error: reason,
    });

    await prisma.$transaction([
      prisma.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.FAILED },
      }),
      prisma.wallet.update({
        where: { id: wallet.id },
        data: { autoTopupEnabled: false },
      }),
    ]);

    const notifyEmail =
      wallet.customer.developer.alertSettings?.lowBalanceEmail ??
      wallet.customer.developer.email;

    await sendPaymentFailedEmail({
      to: notifyEmail,
      customerExternalId: wallet.customer.externalId,
      amount: amount.toFixed(2),
      currency: wallet.currency,
      reason,
    });
  }
}
