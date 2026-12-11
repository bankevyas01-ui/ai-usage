import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { PaymentType, Prisma } from "@prisma/client";
import { errorResponse, handleApiError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getStripe } from "@/lib/stripe";
import {
  applyStripeWebhookFailure,
  applyStripeWebhookSuccess,
} from "@/lib/wallet";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return errorResponse(
        "stripe_webhook_not_configured",
        "STRIPE_WEBHOOK_SECRET is not configured.",
        500
      );
    }

    const signature = request.headers.get("stripe-signature");
    if (!signature) {
      return errorResponse(
        "invalid_signature",
        "Missing stripe-signature header.",
        400
      );
    }

    const rawBody = await request.text();
    const stripe = getStripe();

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch (err) {
      logger.warn("Stripe webhook signature verification failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      return errorResponse(
        "invalid_signature",
        "Stripe webhook signature verification failed.",
        400
      );
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid") {
        return NextResponse.json({ received: true, skipped: "unpaid" });
      }

      const paymentIntentId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;

      const amount =
        session.amount_total !== null
          ? new Prisma.Decimal(session.amount_total).div(100)
          : undefined;

      await applyStripeWebhookSuccess({
        stripeEventId: event.id,
        eventType: event.type,
        paymentId: session.metadata?.paymentId,
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        customerId: session.metadata?.customerId,
        amount,
        currency: session.currency ?? "USD",
        paymentType: PaymentType.MANUAL_TOPUP,
      });
    } else if (event.type === "payment_intent.succeeded") {
      const intent = event.data.object as Stripe.PaymentIntent;
      const paymentType =
        intent.metadata?.type === PaymentType.AUTO_TOPUP
          ? PaymentType.AUTO_TOPUP
          : PaymentType.MANUAL_TOPUP;

      await applyStripeWebhookSuccess({
        stripeEventId: event.id,
        eventType: event.type,
        paymentId: intent.metadata?.paymentId,
        stripePaymentIntentId: intent.id,
        customerId: intent.metadata?.customerId,
        amount: new Prisma.Decimal(intent.amount_received || intent.amount).div(
          100
        ),
        currency: intent.currency,
        paymentType,
      });
    } else if (event.type === "payment_intent.payment_failed") {
      const intent = event.data.object as Stripe.PaymentIntent;
      await applyStripeWebhookFailure({
        stripeEventId: event.id,
        eventType: event.type,
        paymentId: intent.metadata?.paymentId,
        stripePaymentIntentId: intent.id,
        reason: intent.last_payment_error?.message,
      });
    } else {
      logger.info("Unhandled Stripe webhook event type", { type: event.type });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    return handleApiError(err);
  }
}
