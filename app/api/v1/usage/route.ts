import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authenticateApiKey } from "@/lib/auth";
import { corsPreflightResponse, withCors } from "@/lib/cors";
import { handleApiError } from "@/lib/errors";
import { calculateCost } from "@/lib/pricing";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/validation";
import { recordUsageAndDeduct } from "@/lib/wallet";

const MAX_METADATA_BYTES = 16_384; // 16 KB

const usageEventSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  customerId: z.string().trim().min(1).max(128),
  provider: z.string().trim().min(1).max(64),
  model: z.string().trim().min(1).max(128),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  metadata: z
    .record(z.unknown())
    .optional()
    .default({})
    .refine(
      (val) => Buffer.byteLength(JSON.stringify(val), "utf8") <= MAX_METADATA_BYTES,
      { message: "metadata must not exceed 16 KB when serialized" }
    ),
});

export async function OPTIONS(request: Request) {
  return corsPreflightResponse(request);
}

export async function POST(request: Request) {
  try {
    await checkRateLimit(`ip:${getClientIp(request)}`);
    const { developerId, apiKeyId } = await authenticateApiKey(request);
    await checkRateLimit(`key:${apiKeyId}`);
    const body = await parseJsonBody(request, usageEventSchema);

    const cost = await calculateCost(
      body.provider,
      body.model,
      body.inputTokens,
      body.outputTokens,
      developerId
    );

    const result = await recordUsageAndDeduct({
      eventId: body.eventId,
      developerId,
      externalCustomerId: body.customerId,
      provider: body.provider,
      model: body.model,
      inputTokens: body.inputTokens,
      outputTokens: body.outputTokens,
      cost,
      metadata: body.metadata as Prisma.InputJsonValue,
    });

    return withCors(
      NextResponse.json(
        {
          eventId: result.eventId,
          cost: result.cost,
          remainingBalance: result.remainingBalance,
        },
        { status: result.idempotentReplay ? 200 : 201 }
      ),
      request
    );
  } catch (err) {
    return withCors(handleApiError(err), request);
  }
}
