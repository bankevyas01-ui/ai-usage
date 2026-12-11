import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiKey } from "@/lib/auth";
import { corsPreflightResponse, withCors } from "@/lib/cors";
import { handleApiError } from "@/lib/errors";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { createTopupCheckoutSession } from "@/lib/stripe";
import { decimalString, parseJsonBody } from "@/lib/validation";

const topupSchema = z.object({
  amount: decimalString({ exclusiveMin: 0, max: 100_000, maxDecimals: 2 }),
  currency: z.string().trim().length(3).default("USD"),
  successUrl: z.string().url(),
  cancelUrl: z.string().url(),
});

export async function OPTIONS(request: Request) {
  return corsPreflightResponse(request);
}

export async function POST(
  request: Request,
  context: { params: { externalId: string } }
) {
  try {
    await checkRateLimit(`ip:${getClientIp(request)}`);
    const { developerId, apiKeyId } = await authenticateApiKey(request);
    await checkRateLimit(`key:${apiKeyId}`);

    const body = await parseJsonBody(request, topupSchema);
    const session = await createTopupCheckoutSession({
      developerId,
      externalCustomerId: context.params.externalId,
      amount: body.amount,
      currency: body.currency,
      successUrl: body.successUrl,
      cancelUrl: body.cancelUrl,
    });

    return withCors(NextResponse.json(session, { status: 201 }), request);
  } catch (err) {
    return withCors(handleApiError(err), request);
  }
}
